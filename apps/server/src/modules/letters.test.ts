import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildTools, TOOL_CATEGORIES, TOOL_LABELS } from "../chat/tools.js";
import { setSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";
import {
  cancellationLetter,
  type LetterModel,
  letterFileName,
  letterPdf,
  letterText,
} from "./letters.js";

const contract = {
  provider: "Mobilfunk Beispiel GmbH",
  title: "Tarif M",
  contractNumber: "4711-0815",
  endsOn: "2027-02-28",
  cancelBy: "2026-11-28",
};

const full = {
  senderName: "Erika Beispiel",
  senderAddress: "Ahornweg 12\n00000 Musterstadt",
  recipientAddress: "Kundenservice\nPostfach 00 00\n00000 Beispielstadt",
  place: "Musterstadt",
  date: "2026-11-12",
};

const lineTexts = (m: LetterModel, role: string) =>
  m.blocks.flatMap((b) =>
    b.kind === "line" && b.role === role
      ? [b.parts.map((p) => (p.kind === "gap" ? `[${p.label}]` : p.text)).join("")]
      : [],
  );

describe("Kündigungsschreiben: Briefmodell", () => {
  it("mit allen Angaben: keine Lücken, Betreff mit Nummer, Frist hervorgehoben", () => {
    const m = cancellationLetter(contract, full, "2026-11-12");
    expect(m.gaps).toEqual([]);
    expect(lineTexts(m, "sender")).toEqual(["Erika Beispiel", "Ahornweg 12", "00000 Musterstadt"]);
    expect(lineTexts(m, "recipient")).toEqual([
      "Mobilfunk Beispiel GmbH",
      "Kundenservice",
      "Postfach 00 00",
      "00000 Beispielstadt",
    ]);
    expect(lineTexts(m, "date")).toEqual(["Musterstadt, 12.11.2026"]);
    expect(lineTexts(m, "subject")).toEqual(["Kündigung meines Vertrags 4711-0815"]);
    expect(lineTexts(m, "signature")).toEqual(["Erika Beispiel"]);
    const text = letterText(m);
    expect(text).toContain(
      "hiermit kündige ich meinen Vertrag „Tarif M“ ordentlich zum nächstmöglichen Zeitpunkt, hilfsweise zum Vertragsende am 28.02.2027.",
    );
    expect(text).toContain("schriftlich.");
    // Die Frist ist als hervorgehobener Teil markiert (unterstrichen in Vorschau und PDF)
    const parts = m.blocks.flatMap((b) => (b.kind === "space" ? [] : b.parts));
    expect(parts).toContainEqual({ kind: "em", text: "fristgerecht bis 28.11.2026" });
  });

  it("fehlende Angaben werden zu Lücken, nie erfunden", () => {
    const m = cancellationLetter(
      { ...contract, contractNumber: null, endsOn: null, title: null },
      {},
      "2026-11-12",
    );
    expect(m.gaps).toEqual([
      "Dein Name",
      "Deine Anschrift",
      "Anschrift des Anbieters",
      "Vertragsnummer",
    ]);
    expect(lineTexts(m, "subject")).toEqual([
      "Kündigung meines Vertrags",
      "Vertragsnummer: [Vertragsnummer]",
    ]);
    const text = letterText(m);
    expect(text).not.toContain("hilfsweise");
    expect(text).toContain("[Deine Anschrift]");
  });

  it("Datum: Feld im Format JJJJ-MM-TT, sonst heute; ohne Ort nur das Datum", () => {
    expect(
      lineTexts(cancellationLetter(contract, { date: "2026-12-01" }, "2026-11-12"), "date"),
    ).toEqual(["01.12.2026"]);
    expect(
      lineTexts(cancellationLetter(contract, { date: "1.12.26" }, "2026-11-12"), "date"),
    ).toEqual(["12.11.2026"]);
  });

  it("eine schon verstrichene Frist steht nicht als „fristgerecht“ im Brief", () => {
    const m = cancellationLetter(contract, { ...full, date: undefined }, "2026-12-05");
    expect(letterText(m)).not.toContain("fristgerecht");
  });

  it("Dateiname ohne Sonderzeichen", () => {
    expect(letterFileName("Müller & Söhne GmbH")).toBe("Kuendigung Mueller Soehne GmbH.pdf");
    expect(letterFileName("§§§")).toBe("Kuendigung Vertrag.pdf");
  });

  it("PDF: gültig, eine A4-Seite", async () => {
    const bytes = await letterPdf(cancellationLetter(contract, full, "2026-11-12"));
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
  });

  it("PDF: Zeichen außerhalb der Standardschrift brechen nichts", async () => {
    const m = cancellationLetter({ ...contract, provider: "Łódź Telecom ✓" }, full, "2026-11-12");
    const doc = await PDFDocument.load(await letterPdf(m));
    expect(doc.getPageCount()).toBe(1);
  });
});

describe("Kündigungsschreiben: Schnittstelle und Werkzeug", () => {
  const post = (body?: unknown) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  async function setup() {
    const t = await testApp();
    const { contract: c } = t.services.contracts.create({
      provider: "Mobilfunk Beispiel GmbH",
      contractNumber: "4711-0815",
      cancelByFixed: "2099-11-28",
    });
    return { ...t, c };
  }

  it("Vorschau nimmt den gemerkten Absender (Name sonst „Mein Name“), Felder haben Vorrang", async () => {
    const { app, db, c } = await setup();
    setSetting(db, "documents", {
      privateCategories: [],
      naming: {},
      senderAliases: {},
      ownName: "Erika Beispiel",
    });
    let r = await (await app.request(`/api/vertraege/${c.id}/kuendigung`, post())).json();
    expect(r.text).toContain("Erika Beispiel");
    expect(r.model.gaps).toContain("Deine Anschrift");

    const put = await app.request("/api/einstellungen/brief", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ senderName: "Max Muster", senderAddress: "Weg 1\n00000 Ort" }),
    });
    expect(put.status).toBe(200);
    r = await (await app.request(`/api/vertraege/${c.id}/kuendigung`, post({}))).json();
    expect(r.text).toContain("Max Muster\nWeg 1\n00000 Ort");
    r = await (
      await app.request(`/api/vertraege/${c.id}/kuendigung`, post({ fields: { senderName: "" } }))
    ).json();
    expect(r.model.gaps).toContain("Dein Name");
  });

  it("PDF zum Herunterladen, unbekannter Vertrag 404, ungültiges Datum 400", async () => {
    const { app, c } = await setup();
    const res = await app.request(`/api/vertraege/${c.id}/kuendigung.pdf`, post({ fields: {} }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="Kuendigung Mobilfunk Beispiel GmbH.pdf"',
    );
    const doc = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(doc.getPageCount()).toBe(1);
    expect((await app.request("/api/vertraege/gibtsnicht/kuendigung", post())).status).toBe(404);
    expect(
      (await app.request(`/api/vertraege/${c.id}/kuendigung`, post({ fields: { date: "morgen" } })))
        .status,
    ).toBe(400);
  });

  it("Absender-Einstellung: höchstens 4 Zeilen mit je 80 Zeichen", async () => {
    const { app } = await testApp();
    expect(await (await app.request("/api/einstellungen/brief")).json()).toEqual({
      senderName: "",
      senderAddress: "",
    });
    const put = (senderAddress: string) =>
      app.request("/api/einstellungen/brief", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ senderName: "Erika", senderAddress }),
      });
    expect((await put("a\nb\nc\nd\ne")).status).toBe(400);
    expect((await put("x".repeat(81))).status).toBe(400);
    expect((await put("a\nb\nc\nd")).status).toBe(200);
  });

  it("Werkzeug kuendigung_entwerfen: öffnet die Seite, nennt Lücken, gibt keine Anschrift ans Modell", async () => {
    const { services, db, c } = await setup();
    setSetting(db, "letter", { senderName: "Max Muster", senderAddress: "Geheimweg 7\n00000 Ort" });
    const written: unknown[] = [];
    const tools = buildTools({
      services,
      db,
      sessionId: "s",
      taint: { mail: false },
      writer: { write: (part: unknown) => written.push(part) } as never,
    });
    // biome-ignore lint/suspicious/noExplicitAny: execute-Aufrufe in Tests
    const run = (input: unknown) => (tools.kuendigung_entwerfen as any).execute(input, {});
    const r = await run({ vertragId: c.id });
    expect(r).toMatchObject({
      geoeffnet: true,
      betreff: "Kündigung meines Vertrags 4711-0815",
      fehlt: ["Anschrift des Anbieters"],
    });
    expect(JSON.stringify(r)).not.toContain("Geheimweg");
    expect(written).toEqual([
      {
        type: "data-navigate",
        data: { path: `/vertraege/${c.id}/kuendigung`, label: "Kündigungsschreiben" },
      },
    ]);
    expect(await run({ vertragId: "gibtsnicht" })).toMatchObject({ geoeffnet: false });
    expect(TOOL_CATEGORIES.kuendigung_entwerfen).toBe("lesen");
    expect(TOOL_LABELS.kuendigung_entwerfen).toBe("Kündigungsschreiben entwerfen");
  });
});
