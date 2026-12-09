import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { fixAssistantName, httpTranscriber } from "./stt.js";

const audio = (name = "aufnahme.webm", type = "audio/webm", bytes = 2000) => {
  const form = new FormData();
  form.append("audio", new File([new Uint8Array(bytes)], name, { type }));
  return { method: "POST", body: form };
};

describe("Sprachnachrichten", () => {
  it("erkennt Text und korrigiert den Namen der Assistentin", async () => {
    const { app } = await testApp({
      transcriber: {
        transcribe: async () => ({ text: "Frida, setz Milch auf die Liste", audioSeconds: 3 }),
      },
    });
    const res = await app.request("/api/sprache", audio());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      text: "Frieda, setz Milch auf die Liste",
      audioSeconds: 3,
      durationSec: 3,
      uncertain: [],
    });
  });

  it("reicht unsicher erkannte Wörter durch (korrigierter Name zählt nicht als unsicher)", async () => {
    const { app } = await testApp({
      transcriber: {
        transcribe: async () => ({
          text: "Frida, Termin bei Huber um neun",
          uncertain: ["Frida", "Huber", "neun", "Huber"],
        }),
      },
    });
    const res = await app.request("/api/sprache", audio());
    expect((await res.json()).uncertain).toEqual(["Huber", "neun"]);
  });

  it("Liste vom Dienst wird bereinigt (nur Texte, kurz, höchstens 8)", async () => {
    const { cleanUncertain } = await import("./stt.js");
    expect(cleanUncertain(undefined)).toEqual([]);
    expect(cleanUncertain(["a", 3, "", " b ", "x".repeat(60)])).toEqual(["a", "b", "x".repeat(40)]);
    expect(cleanUncertain(Array.from({ length: 12 }, (_, i) => `w${i}`))).toHaveLength(8);
  });

  it("ohne eingerichteten Dienst: verständliche Meldung (503)", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/sprache", audio());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("nicht eingerichtet");
  });

  it("lehnt fehlende, leere, zu große und falsche Dateien ab", async () => {
    const { app } = await testApp({ transcriber: { transcribe: async () => ({ text: "x" }) } });
    expect(
      (await app.request("/api/sprache", { method: "POST", body: new FormData() })).status,
    ).toBe(400);
    expect((await app.request("/api/sprache", audio("a.webm", "audio/webm", 0))).status).toBe(400);
    expect(
      (await app.request("/api/sprache", audio("a.webm", "audio/webm", 11 * 1024 * 1024))).status,
    ).toBe(400);
    expect((await app.request("/api/sprache", audio("a.txt", "text/plain"))).status).toBe(400);
  });

  it("leerer Text heißt: nichts verstanden, mit Hinweis", async () => {
    const { app } = await testApp({ transcriber: { transcribe: async () => ({ text: "" }) } });
    const res = await app.request("/api/sprache", audio());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("nichts verstanden");
  });

  it("Safari-Aufnahmen (mp4) und Chrome-Aufnahmen (webm) werden angenommen", async () => {
    const seen: string[] = [];
    const { app } = await testApp({
      transcriber: {
        transcribe: async (_a, type) => {
          seen.push(type);
          return { text: "ok" };
        },
      },
    });
    await app.request("/api/sprache", audio("a.mp4", "audio/mp4"));
    await app.request("/api/sprache", audio("a.webm", "audio/webm;codecs=opus"));
    expect(seen).toEqual(["audio/mp4", "audio/webm;codecs=opus"]);
  });
});

describe("Namenskorrektur", () => {
  it("nur bei Frieda, nur als ganzes Wort", () => {
    expect(fixAssistantName("Hallo Frida und Freda, Friedensgespräche", "Frieda")).toBe(
      "Hallo Frieda und Frieda, Friedensgespräche",
    );
    expect(fixAssistantName("Hallo Frida", "Anna")).toBe("Hallo Frida");
  });
});

describe("HTTP-Dienst", () => {
  it("meldet Ausfall und unbrauchbare Aufnahmen verständlich", async () => {
    const down = httpTranscriber("http://127.0.0.1:1", 500);
    await expect(down.transcribe(new Uint8Array(10), "audio/webm")).rejects.toThrow(
      /antwortet nicht/,
    );
  });
});
