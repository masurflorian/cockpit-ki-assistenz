import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildTools } from "./chat/tools.js";
import { ShareService } from "./modules/share.js";
import { testApp } from "./test-helpers.js";

// Nur erfundene Inhalte
async function setup() {
  const ctx = await testApp();
  const token = (await (await ctx.app.request("/api/teilen/schluessel", { method: "POST" })).json())
    .token as string;
  const send = (body: FormData | string, key: string | null = token, json = false) =>
    ctx.app.request("/api/teilen", {
      method: "POST",
      headers: {
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...(json ? { "content-type": "application/json" } : {}),
      },
      body,
    });
  return { ...ctx, token, send };
}

const form = (entries: [string, string | File][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("Teilen vom iPhone", () => {
  it("ohne oder mit falschem Schlüssel: 403, ohne eingerichteten Schlüssel ist der Eingang zu", async () => {
    const s = await setup();
    expect((await s.send(form([["inhalt", "Hallo"]]), null)).status).toBe(403);
    expect((await s.send(form([["inhalt", "Hallo"]]), "falsch")).status).toBe(403);
    await s.app.request("/api/teilen/schluessel", { method: "DELETE" });
    expect((await s.send(form([["inhalt", "Hallo"]]))).status).toBe(403);
    expect(await (await s.app.request("/api/teilen/status")).json()).toMatchObject({
      configured: false,
    });
  });

  it("Link wird Eintrag „link“, Text wird „text“, beide offen bis zum Öffnen", async () => {
    const s = await setup();
    const r = await s.send(form([["inhalt", "https://example.org/erfundenes-rezept"]]));
    expect(r.status).toBe(201);
    await s.send(JSON.stringify({ inhalt: "Erfundene Notiz\nzweite Zeile" }), s.token, true);
    const open = await (await s.app.request("/api/teilen/offen")).json();
    expect(open).toHaveLength(2);
    const link = open.find((i: { kind: string }) => i.kind === "link");
    expect(link).toMatchObject({
      url: "https://example.org/erfundenes-rezept",
      title: "example.org",
    });
    expect(open.find((i: { kind: string }) => i.kind === "text").title).toBe("Erfundene Notiz");

    await s.app.request(`/api/teilen/${link.id}/geoeffnet`, { method: "POST" });
    expect(await (await s.app.request("/api/teilen/offen")).json()).toHaveLength(1);
  });

  it("Safari-Link als .webloc-Datei wird erkannt", async () => {
    const s = await setup();
    const plist = `<?xml version="1.0"?><plist><dict><key>URL</key><string>https://example.org/a</string></dict></plist>`;
    await s.send(
      form([["inhalt", new File([plist], "a.webloc", { type: "application/octet-stream" })]]),
    );
    const [item] = s.services.share.open();
    expect(item).toMatchObject({ kind: "link", url: "https://example.org/a" });
  });

  it("PDF landet in der Ablage, unlesbares HEIC gibt eine verständliche Meldung", async () => {
    const s = await setup();
    const doc = await PDFDocument.create();
    doc.addPage();
    const pdf = await doc.save();
    const r = await s.send(
      form([["inhalt", new File([pdf as BlobPart], "erfunden.pdf", { type: "application/pdf" })]]),
    );
    expect(r.status).toBe(201);
    const [item] = s.services.share.open();
    expect(item?.kind).toBe("datei");
    expect(item?.documentId).toBeTruthy();

    const heic = await s.send(
      form([
        ["inhalt", new File([new Uint8Array([0, 1, 2])], "foto.heic", { type: "image/heic" })],
      ]),
    );
    expect(heic.status).toBe(400);
    expect((await heic.json()).error).toContain("HEIC");
  });

  it("geteiltes_lesen liefert den Inhalt und markiert das Gespräch als fremden Text", async () => {
    const s = await setup();
    await s.send(form([["inhalt", "Erfundener Text zum Besprechen"]]));
    const [item] = s.services.share.open();
    const taint = { mail: false };
    const tools = buildTools({
      services: s.services,
      db: s.db,
      sessionId: "s1",
      writer: { write: () => {} } as never,
      taint,
    });
    // biome-ignore lint/suspicious/noExplicitAny: Werkzeug direkt aufrufen
    const out = await (tools.geteiltes_lesen as any).execute(
      { id: item?.id },
      { toolCallId: "t", messages: [] },
    );
    expect(out.text).toBe("Erfundener Text zum Besprechen");
    expect(taint.mail).toBe(true);
  });

  it("HEIC wird umgewandelt und landet als Dokument in der Ablage", async () => {
    const s = await setup();
    const seen: number[] = [];
    const jpeg = Uint8Array.from(atob(TINY_JPEG), (c) => c.charCodeAt(0));
    const share = new ShareService(
      s.db,
      s.services.documents,
      s.services.push,
      s.services.transcriber,
      async (d) => {
        seen.push(d.byteLength);
        return jpeg;
      },
    );
    const [item] = await share.add([
      { name: "IMG_0001.HEIC", type: "", data: new Uint8Array([1, 2, 3]) },
    ]);
    expect(seen).toEqual([3]);
    expect(item?.kind).toBe("datei");
    expect(item?.documentId).toBeTruthy();
  });

  it("Sprachnachricht wird abgeschrieben, das Audio nicht gespeichert", async () => {
    const calls: string[] = [];
    const ctx = await testApp({
      transcriber: {
        async transcribe(_audio, type) {
          calls.push(type);
          return { text: "Erfundene Bitte: bring Brot mit", audioSeconds: 75 };
        },
      },
    });
    const token = ctx.services.share.createToken();
    const r = await ctx.app.request("/api/teilen", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form([
        ["inhalt", new File([new Uint8Array([9, 9, 9])], "PTT-0001.opus", { type: "" })],
      ]),
    });
    expect(r.status).toBe(201);
    expect(calls).toEqual(["audio/ogg"]);
    const [item] = ctx.services.share.open();
    expect(item).toMatchObject({
      kind: "sprache",
      title: "Sprachnachricht (1 Min.)",
      text: "Erfundene Bitte: bring Brot mit",
      documentId: null,
    });
  });

  it("Webseite als Datei wird zum Link, Link mit Seitentitel bleibt ein Link", async () => {
    const s = await setup();
    const html = `<html><head><title>Erfunden</title><link rel="canonical" href="https://example.org/rezept"></head></html>`;
    await s.send(form([["inhalt", new File([html], "seite.html", { type: "text/html" })]]));
    await s.send(
      form([
        ["inhalt", "Erfundenes Curry"],
        ["inhalt", "https://example.org/curry"],
      ]),
    );
    const open = s.services.share.open();
    expect(open.map((i) => [i.kind, i.url, i.title]).sort()).toEqual([
      ["link", "https://example.org/curry", "Erfundenes Curry"],
      ["link", "https://example.org/rezept", "example.org"],
    ]);
  });
});

// Kleinstes JPEG (1 × 1 Pixel, grau)
const TINY_JPEG =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
