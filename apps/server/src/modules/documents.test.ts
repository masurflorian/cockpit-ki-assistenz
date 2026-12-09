import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";

// Kleinstes gültiges PNG (1 × 1 Pixel)
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

async function pdfBytes(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return doc.save();
}

const upload = (files: { name: string; data: Uint8Array; type: string }[], extra = {}) => {
  const form = new FormData();
  for (const f of files)
    form.append("dateien", new File([f.data as BlobPart], f.name, { type: f.type }));
  for (const [k, v] of Object.entries(extra)) form.append(k, String(v));
  return { method: "POST", body: form };
};

describe("Dokumente", () => {
  it("legt aus mehreren Fotos ein PDF an und liefert das Original zurück", async () => {
    const { app } = await testApp();
    const res = await app.request(
      "/api/dokumente",
      upload(
        [
          { name: "seite1.png", data: PNG, type: "image/png" },
          { name: "seite2.png", data: PNG, type: "image/png" },
        ],
        { name: "Mobilfunkvertrag Beispiel", kategorie: "vertrag" },
      ),
    );
    expect(res.status).toBe(201);
    const doc = await res.json();
    expect(doc).toMatchObject({
      name: "Mobilfunkvertrag Beispiel",
      category: "vertrag",
      pageCount: 2,
      private: false,
    });

    const file = await app.request(`/api/dokumente/${doc.id}/datei`);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    const loaded = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
    expect(loaded.getPageCount()).toBe(2);
  });

  it("übernimmt eine PDF-Datei unverändert und nimmt den Dateinamen als Namen", async () => {
    const { app } = await testApp();
    const data = await pdfBytes(3);
    const doc = await (
      await app.request(
        "/api/dokumente",
        upload([{ name: "Rechnung März.pdf", data, type: "application/pdf" }]),
      )
    ).json();
    expect(doc).toMatchObject({
      name: "Rechnung März",
      category: "sonstiges",
      pageCount: 3,
      sizeBytes: data.byteLength,
    });
    const back = new Uint8Array(
      await (await app.request(`/api/dokumente/${doc.id}/datei`)).arrayBuffer(),
    );
    expect(back).toEqual(new Uint8Array(data));
  });

  it("lehnt falsche, leere und beschädigte Dateien ab", async () => {
    const { app } = await testApp();
    const txt = new TextEncoder().encode("kein Bild");
    for (const f of [
      { name: "a.txt", data: txt, type: "text/plain" },
      { name: "leer.pdf", data: new Uint8Array(), type: "application/pdf" },
      {
        name: "kaputt.pdf",
        data: new TextEncoder().encode("%PDF-1.4 kaputt"),
        type: "application/pdf",
      },
    ]) {
      const r = await app.request("/api/dokumente", upload([f]));
      expect(r.status, f.name).toBe(400);
    }
    expect((await app.request("/api/dokumente", upload([]))).status).toBe(400);
  });

  it("filtert nach Kategorie und Name, bearbeitet und löscht (Papierkorb)", async () => {
    const { app } = await testApp();
    const make = async (name: string, kategorie: string) =>
      (
        await app.request(
          "/api/dokumente",
          upload([{ name: "x.png", data: PNG, type: "image/png" }], {
            name,
            kategorie,
            duplikat: "behalten",
          }),
        )
      ).json();
    const a = await make("Haftpflicht Beispiel", "versicherung");
    await make("Stromrechnung 100%", "beleg");

    const byCat = await (await app.request("/api/dokumente?kategorie=versicherung")).json();
    expect(byCat.map((d: { id: string }) => d.id)).toEqual([a.id]);
    const byName = await (await app.request("/api/dokumente?q=100%25")).json();
    expect(byName).toHaveLength(1);

    const patched = await (
      await app.request(`/api/dokumente/${a.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Haftpflicht 2026", private: true, category: "gesundheit" }),
      })
    ).json();
    expect(patched).toMatchObject({
      name: "Haftpflicht 2026",
      private: true,
      category: "gesundheit",
    });
    const bad = await app.request(`/api/dokumente/${a.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: "geheim" }),
    });
    expect(bad.status).toBe(400);

    expect((await app.request(`/api/dokumente/${a.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/dokumente/${a.id}`)).status).toBe(404);
    expect((await app.request(`/api/dokumente/${a.id}/datei`)).status).toBe(404);
    expect(await (await app.request("/api/dokumente")).json()).toHaveLength(1);
  });

  it("Namensschema: Standard lesen, ändern, nur Abweichungen speichern, Unbekanntes ablehnen", async () => {
    const { app } = await testApp();
    const put = (body: unknown) => ({
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const start = await (await app.request("/api/dokumente/benennung")).json();
    const lohn = start.types.find((t: { art: string }) => t.art === "Lohnabrechnung");
    expect(lohn.rule).toEqual({ date: "monat", sender: true, person: true });
    expect(start.privateCategories).toEqual(["gesundheit", "bank"]);

    const changed = await (
      await app.request(
        "/api/dokumente/benennung",
        put({
          naming: {
            Rechnung: { date: "monat", sender: true, person: true },
            // identisch mit dem Standard: wird nicht gespeichert
            Vertrag: { date: "tag", sender: true, person: false },
          },
          privateCategories: ["gesundheit", "bank", "steuer"],
          senderAliases: { "Jörg Beispiel": "fotostudio24" },
          ownName: "Tom Muster",
        }),
      )
    ).json();
    expect(changed.types.find((t: { art: string }) => t.art === "Rechnung").rule).toEqual({
      date: "monat",
      sender: true,
      person: true,
    });
    expect(changed.privateCategories).toContain("steuer");
    expect(changed.senderAliases).toEqual({ "Jörg Beispiel": "fotostudio24" });
    expect(changed.ownName).toBe("Tom Muster");

    const bad = await app.request(
      "/api/dokumente/benennung",
      put({ naming: { Quatsch: { date: "tag", sender: true, person: true } } }),
    );
    expect(bad.status).toBe(400);
    const worse = await app.request(
      "/api/dokumente/benennung",
      put({ naming: { Rechnung: { date: "nie", sender: true, person: true } } }),
    );
    expect(worse.status).toBe(400);
  });
});

// Zweites, anderes PNG (1 × 1 Pixel, andere Bytes)
const PNG2 = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);

describe("Dokumente: Dubletten", () => {
  const png = (name: string, data = PNG) => ({ name, data, type: "image/png" });

  it("dieselbe Datei noch einmal: 409 mit dem vorhandenen Dokument; „behalten“ legt trotzdem an", async () => {
    const { app } = await testApp();
    const first = await (
      await app.request("/api/dokumente", upload([png("a.png")], { name: "Rechnung Beispiel" }))
    ).json();
    const again = await app.request("/api/dokumente", upload([png("b.png")]));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      error: "Gibt es schon als „Rechnung Beispiel“",
      duplicateOf: { id: first.id, name: "Rechnung Beispiel", createdAt: first.createdAt },
    });
    const kept = await app.request(
      "/api/dokumente",
      upload([png("b.png")], { duplikat: "behalten" }),
    );
    expect(kept.status).toBe(201);
    expect((await (await app.request("/api/dokumente")).json()).length).toBe(2);
  });

  it("gelöschte Dokumente zählen nicht", async () => {
    const { app } = await testApp();
    const first = await (await app.request("/api/dokumente", upload([png("a.png")]))).json();
    await app.request(`/api/dokumente/${first.id}`, { method: "DELETE" });
    expect((await app.request("/api/dokumente", upload([png("a.png")]))).status).toBe(201);
  });

  it("dieselben Seiten in anderer Reihenfolge sind keine Dublette", async () => {
    const { app } = await testApp();
    const ab = await app.request("/api/dokumente", upload([png("1.png"), png("2.png", PNG2)]));
    expect(ab.status).toBe(201);
    const ba = await app.request("/api/dokumente", upload([png("2.png", PNG2), png("1.png")]));
    expect(ba.status).toBe(201);
    const same = await app.request("/api/dokumente", upload([png("x.png"), png("y.png", PNG2)]));
    expect(same.status).toBe(409);
  });
});

describe("Bereiche und Sammelordner", () => {
  const add = async (
    app: Awaited<ReturnType<typeof testApp>>["app"],
    name: string,
    kategorie = "sonstiges",
  ) => {
    const res = await app.request(
      "/api/dokumente",
      upload([{ name: "x.pdf", data: await pdfBytes(1), type: "application/pdf" }], {
        name,
        kategorie,
        duplikat: "behalten",
      }),
    );
    return (await res.json()) as { id: string; area: string; taxRelevant: boolean };
  };

  it("leitet den Bereich aus der Art ab, sonst aus der Kategorie; Wohnen und Auto nie von selbst", async () => {
    const { app } = await testApp();
    expect((await add(app, "2026-03-01 Lohnabrechnung Erfundene GmbH – Max Muster")).area).toBe(
      "arbeit",
    );
    const steuer = await add(app, "2026-05-02 Steuerbescheid Finanzamt Beispielstadt");
    expect([steuer.area, steuer.taxRelevant]).toEqual(["finanzen", true]);
    expect((await add(app, "Police Beispiel", "versicherung")).area).toBe("versicherung");
    expect((await add(app, "2026-01-10 Rechnung Stadtwerke Beispiel", "beleg")).area).toBe(
      "sonstiges",
    );
  });

  it("Sammelordner Rechnungen und Steuer; Bereich und steuerrelevant von Hand", async () => {
    const { app, services } = await testApp();
    const r = await add(app, "2026-01-10 Rechnung Stadtwerke Beispiel", "beleg");
    await add(app, "2026-02-11 Bescheid Stadt Beispiel", "amt");
    await add(app, "Notizzettel");
    const names = (c: "rechnungen" | "steuer") =>
      services.documents.list({ collection: c }).map((d) => d.name);
    expect(names("rechnungen")).toEqual(["2026-01-10 Rechnung Stadtwerke Beispiel"]);
    expect(names("steuer")).toEqual(["2026-02-11 Bescheid Stadt Beispiel"]);
    const res = await app.request(`/api/dokumente/${r.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ area: "wohnen", taxRelevant: true }),
    });
    expect(res.status).toBe(200);
    expect(names("steuer")).toHaveLength(2);
    const wohnen = await (await app.request("/api/dokumente?bereich=wohnen")).json();
    expect(wohnen.map((d: { id: string }) => d.id)).toEqual([r.id]);
  });

  it("übernommene Benennung leitet den Bereich nach, ein von Hand gesetzter bleibt", async () => {
    const { app, services } = await testApp();
    const d = await add(app, "Scan 1");
    services.documents.update(d.id, { name: "2026-04-01 Befund Praxis Erfunden" });
    expect(services.documents.get(d.id).area).toBe("gesundheit");
    const e = await add(app, "Scan 2");
    services.documents.update(e.id, { area: "auto" });
    services.documents.update(e.id, { name: "2026-04-02 Kontoauszug Bank Erfunden" });
    expect(services.documents.get(e.id).area).toBe("auto");
  });

  it("Gesundheit, Finanzen und Arbeit sind immer privat; die Suche zeigt Privates nur über den Namen", async () => {
    const { app, services } = await testApp();
    const d = await add(app, "2026-04-01 Arztbrief Praxis Erfunden");
    expect(services.documents.isPrivate(d.id)).toBe(true);
    const n = await add(app, "Bedienungsanleitung Wasserkocher");
    expect(services.documents.isPrivate(n.id)).toBe(false);
    services.documents.update(n.id, { area: "finanzen" });
    expect(services.documents.isPrivate(n.id)).toBe(true);
  });
});
