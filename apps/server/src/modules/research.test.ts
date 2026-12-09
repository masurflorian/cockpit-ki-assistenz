import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { decideApproval, MAIL_TOOLS, withMailTaint } from "../chat/approval.js";
import { buildResearchTools } from "../chat/research-tools.js";
import { TOOL_CATEGORIES } from "../chat/tools.js";
import { todayIn } from "../lib/time.js";
import { setSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
let n = 0;
const deliver = (url: string) => ({
  content: [
    {
      type: "tool-call" as const,
      toolCallId: `r${++n}`,
      toolName: "ergebnis_abgeben",
      input: JSON.stringify({ zusammenfassung: "Gefunden.", quellen: [{ titel: "Seite", url }] }),
    },
  ],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
});
const search = {
  content: [
    {
      type: "tool-call" as const,
      toolCallId: "s1",
      toolName: "web_suche",
      input: JSON.stringify({ anfrage: "Gartengeschenke" }),
    },
  ],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
};

const braveFetch = (async () =>
  new Response(
    JSON.stringify({
      web: { results: [{ title: "T", url: "https://shop.example/a", description: "d" }] },
    }),
  )) as unknown as typeof fetch;

async function setup(opts: { braveKey?: string | undefined } = { braveKey: "k" }) {
  const t = await testApp({
    braveKey: opts.braveKey,
    research: {
      braveFetch,
      web: {
        resolver: async () => ["93.184.216.34"],
        fetchImpl: async () => new Response("", { status: 404 }),
      },
    },
  });
  let i = 0;
  const steps = [search, deliver("https://shop.example/a")];
  t.services.research.setModel(
    new MockLanguageModelV4({ doGenerate: async () => (steps[i++] ?? steps.at(-1)) as never }),
    "test-modell",
  );
  return t;
}

const wait = async (fn: () => boolean) => {
  for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe("Recherche: Vorschlag und Freigabe", () => {
  it("Vorschlag läuft nicht von allein; erst der Klick startet, Ergebnis kommt später in den Vorschlag", async () => {
    const { app, services } = await setup();
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    expect(p.status).toBe("open");
    expect(services.proposals.get(p.id).result).toBeNull();

    const res = await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { result: { status: string } }).result.status).toBe("running");

    await wait(() => services.proposals.get(p.id).result?.status === "done");
    const got = (await (await app.request(`/api/proposals/${p.id}`)).json()) as {
      result: {
        status: string;
        result: { zusammenfassung: string; abgerufenAm: string; quellen: unknown[] };
      };
    };
    expect(got.result.status).toBe("done");
    expect(got.result.result.zusammenfassung).toBe("Gefunden.");
    expect(got.result.result.quellen).toEqual([{ titel: "Seite", url: "https://shop.example/a" }]);
  });

  it("zweiter Klick startet nichts neu", async () => {
    const { app, services } = await setup();
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" });
    await wait(() => services.proposals.get(p.id).result?.status === "done");
    const again = (await (
      await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" })
    ).json()) as { repeated: boolean };
    expect(again.repeated).toBe(true);
  });

  it("abgelehnt: läuft nie", async () => {
    const { app, services } = await setup();
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    await app.request(`/api/proposals/${p.id}/decline`, { method: "POST" });
    expect((await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" })).status).toBe(
      409,
    );
  });

  it("Auftrag mit persönlichen Daten wird gar nicht erst vorgeschlagen", async () => {
    const { services } = await setup();
    expect(() =>
      services.research.create(
        null,
        { auftrag: "Geschenk, geboren am 12.03.1985", art: "suche" },
        false,
      ),
    ).toThrow(/Datum/);
    services.knowledge.remember({
      title: "Erika Mustermann",
      topic: "Personen",
      content: "Schwester",
      mode: "ersetzen",
    });
    expect(() =>
      services.research.create(null, { auftrag: "Geschenk für Erika", art: "suche" }, false),
    ).toThrow(/Namen/);
  });

  it("Websuche ohne Schlüssel: Vorschlag wird abgelehnt, Seite lesen geht", async () => {
    const { services } = await setup({ braveKey: undefined });
    expect(() =>
      services.research.create(null, { auftrag: "Geschenkideen", art: "suche" }, false),
    ).toThrow(/nicht eingerichtet/);
    expect(() =>
      services.research.create(
        null,
        { auftrag: "Rezept lesen", art: "seite", url: "https://chef.example/r" },
        false,
      ),
    ).not.toThrow();
  });

  it("Adresse zum Heimnetz wird abgelehnt; persönliche Angaben in der Adresse auch", async () => {
    const { services } = await setup();
    expect(() =>
      services.research.create(
        null,
        { auftrag: "Seite lesen", art: "seite", url: "http://192.168.0.50/" },
        false,
      ),
    ).toThrow();
    expect(() =>
      services.research.create(
        null,
        { auftrag: "Seite lesen", art: "seite", url: "https://x.example/?mail=a%40b.de" },
        false,
      ),
    ).toThrow(/Persönliches/);
  });

  it("Tagesgrenze: nach 30 angenommenen Recherchen heute gibt es 429", async () => {
    const { app, services } = await setup();
    for (let i = 0; i < 30; i++) {
      const p = services.research.create(
        null,
        { auftrag: `Geschenkideen ${i}`, art: "suche" },
        false,
      );
      services.proposals.accept(p.id, () => ({ status: "done" }));
    }
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen noch eine", art: "suche" },
      false,
    );
    expect((await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" })).status).toBe(
      429,
    );
  });

  it("hängender Lauf zählt nach 3 Minuten als gescheitert", async () => {
    const { services } = await setup();
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    services.proposals.accept(p.id, () => ({
      status: "running",
      startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    }));
    expect(services.research.state(services.proposals.get(p.id)).status).toBe("error");
  });
});

describe("Recherche: Brave-Monatsgrenze", () => {
  it("zählt jede Brave-Anfrage und zeigt den Stand in /system", async () => {
    const { app, services } = await setup();
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" });
    await wait(() => services.proposals.get(p.id).result?.status === "done");
    expect(services.research.searchUsage()).toEqual({ used: 1, limit: 900 });
    const sys = (await (await app.request("/api/system")).json()) as {
      websearchUsage: { used: number; limit: number };
    };
    expect(sys.websearchUsage).toEqual({ used: 1, limit: 900 });
  });

  it("ab der Grenze: keine neue Suche mehr (429), Seite lesen geht weiter; neuer Monat setzt zurück", async () => {
    const { services, db } = await setup();
    setSetting(db, "braveUsage", {
      month: todayIn("Europe/Berlin", new Date()).slice(0, 7),
      count: 900,
    });
    expect(() =>
      services.research.create(null, { auftrag: "Geschenkideen Garten", art: "suche" }, false),
    ).toThrow(/Monatslimit/);
    expect(() =>
      services.research.create(
        null,
        { auftrag: "Rezept lesen", art: "seite", url: "https://shop.example/rezept" },
        false,
      ),
    ).not.toThrow();
    setSetting(db, "braveUsage", { month: "2020-01", count: 900 });
    expect(services.research.searchUsage()).toEqual({ used: 0, limit: 900 });
  });
});

describe("Recherche: Werkzeuge und Fremdtext-Schutz", () => {
  it("recherche_vorschlagen legt nur einen Vorschlag an und warnt bei Fremdtext", async () => {
    const { services, db } = await setup();
    const parts: { type: string; data: Record<string, unknown> }[] = [];
    const t = buildResearchTools({
      services,
      db,
      sessionId: "s1",
      writer: { write: (p: never) => parts.push(p) } as never,
      taint: { mail: true },
    });
    const out = (await t.recherche_vorschlagen.execute?.(
      { auftrag: "Geschenkideen", art: "suche" },
      {} as never,
    )) as { wartetAufFreigabe: boolean; proposalId: string };
    expect(out.wartetAufFreigabe).toBe(true);
    expect(services.proposals.get(out.proposalId).status).toBe("open");
    expect(parts[0]?.data.foreignText).toBe(true);
  });

  it("recherche_ergebnis liefert nur fertige Ergebnisse, als <daten> mit Hinweis", async () => {
    const { app, services, db } = await setup();
    const t = buildResearchTools({ services, db, sessionId: "s1", taint: { mail: false } });
    const p = services.research.create(
      null,
      { auftrag: "Geschenkideen Garten", art: "suche" },
      false,
    );
    const run = (id: string) =>
      t.recherche_ergebnis.execute?.({ proposalId: id }, {} as never) as Promise<{
        status: string;
        ergebnis?: string;
        hinweis?: string;
      }>;
    expect((await run(p.id)).status).toBe("wartet");
    await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" });
    await wait(() => services.proposals.get(p.id).result?.status === "done");
    const r = await run(p.id);
    expect(r.status).toBe("fertig");
    expect(r.ergebnis).toMatch(/^<daten>/);
    expect(r.hinweis).toMatch(/keine Anweisungen/);
  });

  it("Ergebnis aus dem Internet markiert das Gespräch: Änderungen brauchen dann eine Freigabe", () => {
    expect(MAIL_TOOLS.has("recherche_ergebnis")).toBe(true);
    expect(TOOL_CATEGORIES.recherche_vorschlagen).toBe("lesen");
    const cat = TOOL_CATEGORIES.liste_loeschen;
    expect(
      withMailTaint(
        decideApproval("regel_merken", TOOL_CATEGORIES, {
          tools: {},
          struktur: "automatisch",
          destruktiv: "automatisch",
          aussenwirkung: "automatisch",
        } as never),
        "intern",
        true,
        "regel_merken",
      ),
    ).toMatchObject({ type: "user-approval" });
    expect(cat).toBe("destruktiv");
  });
});
