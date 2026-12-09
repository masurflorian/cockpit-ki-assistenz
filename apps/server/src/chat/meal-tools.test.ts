import { describe, expect, it } from "vitest";
import { todayIn } from "../lib/time.js";
import { acceptProposal } from "../modules/proposal-actions.js";
import { testApp } from "../test-helpers.js";
import { buildTools } from "./tools.js";

// Nur erfundene Rezepte und Gerichte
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
  const book = ctx.services.cookbook;
  const meal = (date: string, dish: string, more: { servings?: number; cooked?: boolean } = {}) => {
    const m = book.addMeal({ date, dish, servings: more.servings ?? null }).meal;
    return more.cooked ? book.updateMeal(m.id, { cooked: true }).meal : m;
  };
  return { ...ctx, parts, run, book, meal };
}

const today = () => todayIn("Europe/Berlin");
const plus = (n: number) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const linsen = {
  name: "Erfundener Linseneintopf",
  servings: 4,
  ingredients: "250 g rote Linsen\n2 Zwiebeln\n1 EL Olivenöl",
};
const pasta = {
  name: "Erfundene Pasta",
  servings: 2,
  ingredients: "200 g Nudeln\n1 Zwiebel\n400 g Tomaten",
};

describe("Wochenplan", () => {
  it("essen_planen verknüpft ein eindeutiges Rezept, wochenplan_ansehen zeigt es", async () => {
    const s = await setup();
    const r = s.book.createRecipe(pasta).recipe;
    const planned = await s.run("essen_planen", { tag: plus(1), gericht: "erfundene pasta" });
    expect(planned.rezeptId).toBe(r.id);
    const list = await s.run("wochenplan_ansehen", {});
    expect(list.map((m: { gericht: string }) => m.gericht)).toEqual(["erfundene pasta"]);
  });

  it("essen_entfernen lässt sich rückgängig machen", async () => {
    const s = await setup();
    const m = s.meal(today(), "Erfundene Suppe");
    await s.run("essen_entfernen", { id: m.id });
    expect(s.book.meals(today(), today())).toHaveLength(0);
    const logId = s.services.activity.list()[0]?.id as string;
    s.services.activity.undo(logId);
    expect(s.book.meals(today(), today())).toHaveLength(1);
  });
});

describe("Einkauf für die Woche", () => {
  it("ohne geplante Essen: ehrlicher Fehler", async () => {
    const s = await setup();
    expect((await s.run("woche_einkauf_vorschlagen", {})).fehler).toMatch(/nichts/);
  });

  it("fasst die Zutaten mehrerer Essen zusammen, rechnet auf die Portionen um, lässt Gekochtes und Fernes weg", async () => {
    const s = await setup();
    s.book.createRecipe(linsen);
    s.book.createRecipe(pasta);
    s.meal(today(), "Erfundener Linseneintopf", { servings: 6 });
    s.meal(plus(1), "Erfundene Pasta"); // Standard 3 von 2
    s.meal(plus(2), "Erfundene Suppe"); // kein Rezept
    s.meal(plus(3), "Erfundene Pasta", { cooked: true });
    s.meal(plus(30), "Erfundene Pasta");
    const r = await s.run("woche_einkauf_vorschlagen", {});
    expect(r.ohneRezept).toEqual(["Erfundene Suppe"]);
    const card = s.parts.find((p) => p.type === "data-shoppingPick")?.data as {
      items: { name: string; quantity: string | null }[];
      hinweise: string[];
    };
    const list = card.items.map((i) => `${i.name}|${i.quantity ?? ""}`);
    expect(list).toContain("rote Linsen|375 g");
    expect(list).toContain("Zwiebeln|3");
    expect(list).toContain("Zwiebel|1,5");
    expect(list).toContain("Nudeln|300 g");
    expect(card.hinweise.join(" ")).toContain("Erfundene Suppe");
  });

  it("Karte → Annehmen legt auf die Einkaufsliste", async () => {
    const s = await setup();
    s.book.createRecipe(linsen);
    s.meal(today(), "Erfundener Linseneintopf", { servings: 4 });
    const r = await s.run("woche_einkauf_vorschlagen", { tage: 3 });
    acceptProposal(s.services, r.proposalId as string, { selected: [0] });
    expect(s.services.shopping.list().map((i) => i.name)).toEqual(["rote Linsen"]);
  });

  it("ein verknüpftes Rezept hat Vorrang vor dem Namen", async () => {
    const s = await setup();
    const r = s.book.createRecipe(pasta).recipe;
    s.book.addMeal({ date: today(), dish: "Abends was Schnelles", recipeId: r.id });
    const out = await s.run("woche_einkauf_vorschlagen", {});
    expect(out.gerichte).toEqual(["Abends was Schnelles"]);
  });
});

describe("gekocht_melden", () => {
  it("trägt Kochbuch und Wochenplan ein und lässt sich rückgängig machen", async () => {
    const s = await setup();
    const rec = s.book.createRecipe({ ...linsen, notes: "Gelesen am 12.11." }).recipe;
    const entry = s.meal(today(), "Erfundener Linseneintopf");
    const r = await s.run("gekocht_melden", {
      gericht: "erfundener linseneintopf",
      bewertung: 4,
      notiz: "mehr Salz",
    });
    expect(r.ok).toBe(true);
    const book = s.book.recipe(rec.id);
    expect(book.lastCookedOn).toBe(today());
    expect(book.rating).toBe(4);
    expect(book.cookedCount).toBe(1);
    expect(book.notes).toContain("Gelesen am 12.11.");
    expect(book.notes).toContain("mehr Salz");
    const plan = s.book.meal(entry.id);
    expect(plan.cooked).toBe(true);
    expect(plan.feedback).toBe("4 von 5. mehr Salz");
    expect(plan.recipeId).toBe(rec.id);
    s.services.activity.undo(r.logId as string);
    expect(s.book.meal(entry.id).cooked).toBe(false);
    expect(s.book.recipe(rec.id).lastCookedOn).toBeNull();
    expect(s.book.recipe(rec.id).cookedCount).toBe(0);
  });

  it("zählt jedes Kochen mit", async () => {
    const s = await setup();
    const r = s.book.createRecipe(pasta).recipe;
    s.meal(today(), "Erfundene Pasta");
    s.meal(plus(-1), "Erfundene Pasta");
    await s.run("gekocht_melden", { gericht: "Erfundene Pasta", bewertung: 4 });
    await s.run("gekocht_melden", { gericht: "Erfundene Pasta", tag: plus(-1) });
    expect(s.book.recipe(r.id).cookedCount).toBe(2);
  });

  it("unbekanntes Gericht: nichts geschrieben, klare Antwort", async () => {
    const s = await setup();
    const r = await s.run("gekocht_melden", { gericht: "Gibt es nicht" });
    expect(r.fehler).toBe("Nichts eingetragen.");
  });
});

describe("rezept_aendern", () => {
  it("ändert nur die genannten Felder und lässt sich rückgängig machen", async () => {
    const s = await setup();
    const r = s.book.createRecipe(linsen).recipe;
    const out = await s.run("rezept_aendern", {
      id: r.id,
      zutaten: "250 g rote Linsen\n2 Zwiebeln\n2 EL Olivenöl\n1 TL Salz",
      portionen: 6,
    });
    expect(out.ok).toBe(true);
    const after = s.book.recipe(r.id);
    expect(after.ingredients).toContain("1 TL Salz");
    expect(after.servings).toBe(6);
    expect(after.steps).toBe(r.steps);
    expect(after.name).toBe(r.name);
    expect(out.logId).toBeTruthy();
    s.services.activity.undo(out.logId);
    expect(s.book.recipe(r.id).ingredients).toBe(r.ingredients);
  });

  it("meldet einen Fehler ohne Änderung", async () => {
    const s = await setup();
    const r = s.book.createRecipe(linsen).recipe;
    expect((await s.run("rezept_aendern", { id: r.id })).fehler).toBeTruthy();
  });
});

describe("rezept_anlegen", () => {
  it("legt ein Rezept direkt an, Rückgängig entfernt es; gleicher Name wird abgelehnt", async () => {
    const s = await setup();
    const out = await s.run("rezept_anlegen", {
      name: "Erfundener Linseneintopf süß-sauer",
      art: "Hauptgericht",
      portionen: 4,
      zutaten: "250 g rote Linsen\n1 EL Essig",
      schritte: "Linsen kochen\nAbschmecken",
      notiz: "Einen Tag vorher kochen.",
    });
    expect(out.ok).toBe(true);
    expect(s.book.recipe(out.id)).toMatchObject({
      kind: "Hauptgericht",
      servings: 4,
      notes: "Einen Tag vorher kochen.",
    });
    const twin = await s.run("rezept_anlegen", { name: "erfundener linseneintopf süß-sauer" });
    expect(twin.fehler).toContain("gibt es schon");
    s.services.activity.undo(out.logId);
    expect(s.book.recipes()).toHaveLength(0);
  });
});
