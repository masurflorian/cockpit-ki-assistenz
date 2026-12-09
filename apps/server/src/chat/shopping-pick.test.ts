import { describe, expect, it } from "vitest";
import { acceptProposal } from "../modules/proposal-actions.js";
import { getSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";
import { buildTools } from "./tools.js";

// Nur erfundene Rezepte
async function setup() {
  const ctx = await testApp();
  const parts: { type: string; data?: Record<string, unknown> }[] = [];
  const tools = buildTools({
    services: ctx.services,
    db: ctx.db,
    sessionId: "s1",
    writer: { write: (c: never) => void parts.push(c) } as never,
    taint: { mail: false },
  });
  // biome-ignore lint/suspicious/noExplicitAny: Werkzeuge direkt aufrufen
  const run = async (name: keyof typeof tools, input: unknown): Promise<any> =>
    // biome-ignore lint/suspicious/noExplicitAny: siehe oben
    (tools[name] as any).execute(input, { toolCallId: "t", messages: [] });
  const addRecipe = (v: { Name: string; Portionen?: number; Zutaten?: string }) => {
    ctx.services.cookbook.createRecipe({
      name: v.Name,
      servings: v.Portionen ?? null,
      ingredients: v.Zutaten ?? "",
    });
  };
  const list = () =>
    ctx.services.shopping.list().map((i) => `${i.name}|${i.quantity ?? ""}|${i.section}`);
  return { ...ctx, parts, run, addRecipe, list };
}

const linsen = {
  Name: "Erfundener Linseneintopf",
  Portionen: 4,
  Zutaten:
    "Für den Eintopf:\n250 g rote Linsen\n1 Zwiebel, fein gewürfelt\n2 EL Olivenöl\nSalz\n1 Zwiebel",
};

describe("rezept_einkauf_vorschlagen", () => {
  it("ohne Treffer, mehrdeutig: ehrliche Fehler, nichts vorgeschlagen", async () => {
    const { run, addRecipe, services } = await setup();
    expect((await run("rezept_einkauf_vorschlagen", { rezept: "Linsen" })).fehler).toMatch(
      /kein Rezept/,
    );
    addRecipe({ ...linsen, Name: "Linsensuppe A" });
    addRecipe({ ...linsen, Name: "Linsensuppe B" });
    const r = await run("rezept_einkauf_vorschlagen", { rezept: "Linsensuppe" });
    expect(r.fehler).toMatch(/Mehrere/);
    expect(r.treffer).toHaveLength(2);
    expect(services.proposals.list({ kind: "shopping" })).toHaveLength(0);
  });

  it("rechnet auf die Portionen um, lässt Überschriften weg, fasst doppelte Zutaten zusammen", async () => {
    const { run, addRecipe, parts } = await setup();
    addRecipe(linsen);
    await run("rezept_einkauf_vorschlagen", { rezept: "linseneintopf", portionen: 6 });
    const card = parts.find((p) => p.type === "data-shoppingPick")?.data as {
      factor: number;
      items: { name: string; quantity: string | null }[];
    };
    expect(card.factor).toBe(1.5);
    expect(card.items.map((i) => `${i.name}|${i.quantity ?? ""}`)).toEqual([
      "rote Linsen|375 g",
      "Zwiebel|3",
      "Olivenöl|3 EL",
      "Salz|",
    ]);
  });

  it("ohne Grundportionen wird nicht umgerechnet, die Karte sagt es", async () => {
    const { run, addRecipe, parts } = await setup();
    addRecipe({ Name: "Ohne Menge", Zutaten: "200 g Mehl" });
    await run("rezept_einkauf_vorschlagen", { rezept: "Ohne Menge", portionen: 6 });
    const card = parts.find((p) => p.type === "data-shoppingPick")?.data as {
      factor: number;
      items: { quantity: string | null }[];
      hinweise: string[];
    };
    expect(card.factor).toBe(1);
    expect(card.items[0]?.quantity).toBe("200 g");
    expect(card.hinweise.join(" ")).toMatch(/keine Portionen/);
  });

  it("zeigt, was schon auf der Liste steht", async () => {
    const { run, addRecipe, services, parts } = await setup();
    addRecipe(linsen);
    services.shopping.add([{ name: "Zwiebel", quantity: "2" }]);
    await run("rezept_einkauf_vorschlagen", { rezept: "Linseneintopf" });
    const card = parts.find((p) => p.type === "data-shoppingPick")?.data as {
      items: { name: string; onList: string | null }[];
    };
    expect(card.items.find((i) => i.name === "Zwiebel")?.onList).toBe("2");
    expect(card.items.find((i) => i.name === "Salz")?.onList).toBeNull();
  });
});

describe("Einkauf aus Rezept: Auswahl und Annehmen", () => {
  async function proposal(extra: { portionen?: number } = {}) {
    const s = await setup();
    s.addRecipe(linsen);
    const r = await s.run("rezept_einkauf_vorschlagen", { rezept: "Linseneintopf", ...extra });
    return { ...s, id: r.proposalId as string };
  }

  it("legt nichts an, bevor die Karte bestätigt wird", async () => {
    const { list } = await proposal();
    expect(list()).toEqual([]);
  });

  it("nur die gewählten Zutaten kommen auf die Liste, Bereich aus dem Wörterbuch, ein Protokolleintrag", async () => {
    const { id, services, list } = await proposal();
    const res = acceptProposal(services, id, { selected: [0, 1] });
    expect(list().sort()).toEqual(["Zwiebel|2|Obst & Gemüse", "rote Linsen|250 g|Vorrat"].sort());
    expect((res.result as unknown as { skipped: number }).skipped).toBe(2);
    const logId = (res.result as unknown as { logId: string }).logId;
    expect(logId).toBeTruthy();
    // Wiederholen legt nichts doppelt an
    acceptProposal(services, id, { selected: [0, 1] });
    expect(list()).toHaveLength(2);
    services.activity.undo(logId);
    expect(list()).toEqual([]);
  });

  it("merkt sich, was abgewählt wurde, und wählt es beim nächsten Mal vorab ab", async () => {
    const { id, services, run, db, parts } = await proposal();
    acceptProposal(services, id, { selected: [0, 1] });
    expect(getSetting(db, "pantry").names.sort()).toEqual(["olivenöl", "salz"]);
    parts.length = 0;
    await run("rezept_einkauf_vorschlagen", { rezept: "Linseneintopf" });
    const card = parts.find((p) => p.type === "data-shoppingPick")?.data as {
      items: { name: string; selected: boolean }[];
    };
    expect(card.items.map((i) => `${i.name}:${i.selected}`)).toEqual([
      "rote Linsen:true",
      "Zwiebel:true",
      "Olivenöl:false",
      "Salz:false",
    ]);
    // wer es diesmal doch kauft, ist nicht mehr „vorrätig“
    const next = parts.find((p) => p.type === "data-shoppingPick")?.data?.proposalId as string;
    acceptProposal(services, next, { selected: [0, 1, 2, 3] });
    expect(getSetting(db, "pantry").names).toEqual([]);
  });

  it("ohne Auswahl gilt die Vorauswahl der Karte", async () => {
    const { id, services, list } = await proposal();
    services.shopping.add([]);
    acceptProposal(services, id);
    expect(list()).toHaveLength(4);
  });

  it("falsche Nummern werden abgelehnt, nichts wird geschrieben", async () => {
    const { id, services, list } = await proposal();
    expect(() => acceptProposal(services, id, { selected: [0, 9] })).toThrow(/Auswahl/);
    expect(() => acceptProposal(services, id, { selected: [1, 1] })).toThrow(/Auswahl/);
    expect(list()).toEqual([]);
  });

  it("über die Route: nur Nummern zählen, mitgeschickte Zutaten werden ignoriert, Unsinn ist 400", async () => {
    const { id, app, list } = await proposal();
    const bad = await app.request(`/api/proposals/${id}/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selected: ["alles"] }),
    });
    expect(bad.status).toBe(400);
    const ok = await app.request(`/api/proposals/${id}/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selected: [0], items: [{ name: "Gift", quantity: "1 kg" }] }),
    });
    expect(ok.status).toBe(200);
    expect(list()).toEqual(["rote Linsen|250 g|Vorrat"]);
  });
});

describe("Einkaufsliste: Zusammenführen", () => {
  it("addiert gleiche Einheiten, überschreibt nie, trennt unpassende Einheiten", async () => {
    const { services, list } = await setup();
    const s = services.shopping;
    s.add([{ name: "Mehl", quantity: "200 g" }]);
    s.addMerged([{ name: "Mehl", quantity: "100 g" }]);
    expect(list()).toEqual(["Mehl|300 g|Vorrat"]);
    // andere Einheit: eigene Zeile
    const r = s.addMerged([{ name: "Mehl", quantity: "2 EL" }]);
    expect(r.added).toBe(1);
    expect(list().sort()).toEqual(["Mehl|2 EL|Vorrat", "Mehl|300 g|Vorrat"].sort());
  });

  it("Artikel ohne Menge bleibt unverändert, vorhandener ohne Menge bekommt die neue", async () => {
    const { services, list } = await setup();
    const s = services.shopping;
    s.add([{ name: "Salz" }, { name: "Mehl", quantity: "200 g" }]);
    s.addMerged([{ name: "Salz" }, { name: "Mehl" }]);
    expect(list().sort()).toEqual(["Mehl|200 g|Vorrat", "Salz||Vorrat"].sort());
    s.addMerged([{ name: "Salz", quantity: "1 Prise" }]);
    expect(list()).toContain("Salz|1 Prise|Vorrat");
  });

  it("Abgehakte Artikel werden nicht aufgefüllt: es kommt eine neue Zeile", async () => {
    const { services, list } = await setup();
    const s = services.shopping;
    const [m] = s.add([{ name: "Mehl", quantity: "200 g" }]).items;
    s.setChecked(m?.id as string, true);
    s.addMerged([{ name: "Mehl", quantity: "100 g" }]);
    expect(list().filter((x) => x.startsWith("Mehl"))).toHaveLength(2);
  });
});
