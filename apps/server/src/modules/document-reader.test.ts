import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSuggestion } from "../lib/doc-suggest.js";
import { testApp } from "../test-helpers.js";

const PAGES = [
  "Mobilfunkvertrag Beispiel GmbH\nVertragsnummer 4711-0815\nMonatlicher Grundpreis: 29,99 EUR",
  "Laufzeit: 24 Monate. Kündigungsfrist drei Monate zum Laufzeitende.",
];

async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage();
  return doc.save();
}

const upload = async (name = "scan.pdf") => {
  const form = new FormData();
  form.append("dateien", new File([(await pdf()) as BlobPart], name, { type: "application/pdf" }));
  form.append("duplikat", "behalten"); // gleiche Test-PDF mehrfach ablegen
  return { method: "POST", body: form };
};

const answer = { art: "Vertrag", absender: "Beispiel GmbH", datum: "2025-03-01" };

describe("Dokumente lesen", () => {
  it("liest im Hintergrund, speichert Vorschlag und macht den Text durchsuchbar", async () => {
    const { app, services } = await testApp({
      reading: {
        reader: { read: async () => PAGES },
        suggester: { suggest: async (pages, _n, ctx) => buildSuggestion(answer, pages, ctx) },
      },
    });
    const doc = await (await app.request("/api/dokumente", await upload())).json();
    expect(["neu", "liest"]).toContain(doc.readStatus);
    await services.documentReader.idle();

    const done = await (await app.request(`/api/dokumente/${doc.id}`)).json();
    expect(done.readStatus).toBe("gelesen");
    // Das Datum „2025-03-01“ steht nicht im Text der Testseiten: fehlt im Namen, wird nie geraten
    expect(done.suggestion).toMatchObject({
      name: "Vertrag Beispiel",
      category: "vertrag",
      missing: ["date"],
      // Ordner und Steuer leitet der Server aus dem Vorschlag ab (Karte „Neues Dokument“)
      area: "sonstiges",
      taxRelevant: false,
    });

    const hit = await (await app.request("/api/dokumente?q=4711-0815")).json();
    expect(hit.map((d: { id: string }) => d.id)).toEqual([doc.id]);
    const miss = await (await app.request("/api/dokumente?q=Zahnarzt")).json();
    expect(miss).toHaveLength(0);
  });

  it("Fehler bei der Texterkennung bleibt am Dokument sichtbar, Ablage funktioniert weiter", async () => {
    const { app, services } = await testApp({
      reading: {
        reader: {
          read: async () => {
            throw new Error("tesseract fehlt");
          },
        },
        suggester: { suggest: async () => null },
      },
    });
    const doc = await (await app.request("/api/dokumente", await upload())).json();
    await services.documentReader.idle();
    const after = await (await app.request(`/api/dokumente/${doc.id}`)).json();
    expect(after.readStatus).toBe("fehler");
    expect(after.readError).toContain("tesseract fehlt");
    expect((await app.request(`/api/dokumente/${doc.id}/datei`)).status).toBe(200);
  });

  it("Modellfehler: Text bleibt durchsuchbar, nur der Vorschlag fehlt", async () => {
    const { app, services } = await testApp({
      reading: {
        reader: { read: async () => PAGES },
        suggester: {
          suggest: async () => {
            throw new Error("Modell nicht erreichbar");
          },
        },
      },
    });
    const doc = await (await app.request("/api/dokumente", await upload())).json();
    await services.documentReader.idle();
    const after = await (await app.request(`/api/dokumente/${doc.id}`)).json();
    expect(after).toMatchObject({ readStatus: "gelesen", suggestion: null });
    expect(after.readError).toContain("Modell nicht erreichbar");
    expect(await (await app.request("/api/dokumente?q=Laufzeit")).json()).toHaveLength(1);
  });

  it("verarbeitet mehrere Dokumente nacheinander, nie gleichzeitig", async () => {
    let active = 0;
    let maxActive = 0;
    const { app, services } = await testApp({
      reading: {
        reader: {
          read: async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await new Promise((r) => setTimeout(r, 5));
            active--;
            return PAGES;
          },
        },
        suggester: { suggest: async () => null },
      },
    });
    for (let i = 0; i < 3; i++) await app.request("/api/dokumente", await upload(`d${i}.pdf`));
    await services.documentReader.idle();
    expect(maxActive).toBe(1);
    const all = await (await app.request("/api/dokumente")).json();
    expect(all.map((d: { readStatus: string }) => d.readStatus)).toEqual([
      "gelesen",
      "gelesen",
      "gelesen",
    ]);
  });
});

describe("Neu lesen", () => {
  it("liest ein Dokument erneut und ersetzt den alten Vorschlag", async () => {
    let n = 0;
    const { app, services } = await testApp({
      reading: {
        reader: { read: async () => ["Stadtwerke Beispiel\nRechnung\n14.03.2026"] },
        suggester: {
          suggest: async (pages, _n, ctx) =>
            buildSuggestion(
              n++ === 0
                ? { art: "Beleg", absender: "Stadtwerke Beispiel", datum: "" }
                : { art: "Rechnung", absender: "Stadtwerke Beispiel", datum: "2026-03-14" },
              pages,
              ctx,
            ),
        },
      },
    });
    const doc = await (await app.request("/api/dokumente", await upload())).json();
    await services.documentReader.idle();
    expect((await (await app.request(`/api/dokumente/${doc.id}`)).json()).suggestion.name).toBe(
      "Beleg Stadtwerke Beispiel",
    );
    const again = await app.request(`/api/dokumente/${doc.id}/neu-lesen`, { method: "POST" });
    expect(again.status).toBe(200);
    await services.documentReader.idle();
    expect((await (await app.request(`/api/dokumente/${doc.id}`)).json()).suggestion.name).toBe(
      "2026-03-14 Rechnung Stadtwerke Beispiel",
    );
    expect(
      (await app.request("/api/dokumente/gibtsnicht/neu-lesen", { method: "POST" })).status,
    ).toBe(404);
  });
});
