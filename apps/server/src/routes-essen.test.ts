import { describe, expect, it } from "vitest";
import { todayIn } from "./lib/time.js";
import { testApp } from "./test-helpers.js";

// Nur erfundene Rezepte und Gerichte
const json = (method: string, body?: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("Essen: Rezepte", () => {
  it("liest, ändert und löscht; Planeinträge behalten den Namen ohne Verknüpfung", async () => {
    const { app, services } = await testApp();
    const r = services.cookbook.createRecipe({ name: "Erfundene Pasta", servings: 2 }).recipe;
    const list = await (await app.request("/api/rezepte")).json();
    expect(list.map((x: { name: string }) => x.name)).toEqual(["Erfundene Pasta"]);
    const res = await app.request(`/api/rezepte/${r.id}`, json("PATCH", { rating: 4 }));
    expect((await res.json()).rating).toBe(4);
    const m = services.cookbook.addMeal({
      date: todayIn("Europe/Berlin"),
      dish: "Pasta",
      recipeId: r.id,
    }).meal;
    expect((await app.request(`/api/rezepte/${r.id}`, { method: "DELETE" })).status).toBe(204);
    expect(services.cookbook.meal(m.id)).toMatchObject({ dish: "Pasta", recipeId: null });
    expect((await app.request(`/api/rezepte/${r.id}`)).status).toBe(404);
  });

  it("Zutaten auf die Liste: Vorschlag mit Auswahl, erst das Annehmen schreibt", async () => {
    const { app, services } = await testApp();
    const r = services.cookbook.createRecipe({
      name: "Erfundener Eintopf",
      servings: 2,
      ingredients: "200 g Linsen\n1 Zwiebel",
    }).recipe;
    const res = await app.request(`/api/rezepte/${r.id}/einkauf`, json("POST", { portionen: 4 }));
    expect(res.status).toBe(201);
    const p = await res.json();
    expect(
      p.items.map((i: { name: string; quantity: string }) => `${i.name}|${i.quantity}`),
    ).toEqual(["Linsen|400 g", "Zwiebel|2"]);
    expect(services.shopping.list()).toHaveLength(0);
    await app.request(`/api/proposals/${p.proposalId}/accept`, json("POST", { selected: [0] }));
    expect(services.shopping.list().map((i) => i.name)).toEqual(["Linsen"]);
  });
});

describe("Essen: Wochenplan", () => {
  it("laufende Woche Montag bis Sonntag; anlegen, Rezept wählen, gekocht hin und zurück", async () => {
    const { app, services } = await testApp();
    const r = services.cookbook.createRecipe({ name: "Erfundenes Curry" }).recipe;
    const week = await (await app.request("/api/wochenplan")).json();
    expect(new Date(`${week.von}T12:00:00Z`).getUTCDay()).toBe(1);
    const created = await (
      await app.request("/api/wochenplan", json("POST", { date: week.heute, dish: "Curry" }))
    ).json();
    await app.request(`/api/wochenplan/${created.id}`, json("PATCH", { recipeId: r.id }));
    const cooked = await (
      await app.request(`/api/wochenplan/${created.id}/gekocht`, json("POST", { gekocht: true }))
    ).json();
    expect(cooked.cooked).toBe(true);
    expect(services.cookbook.recipe(r.id).cookedCount).toBe(1);
    await app.request(`/api/wochenplan/${created.id}/gekocht`, json("POST", { gekocht: false }));
    expect(services.cookbook.meal(created.id).cooked).toBe(false);
    expect(services.cookbook.recipe(r.id).cookedCount).toBe(0);
  });

  it("Einkauf für die Woche: ohne Plan 422 mit Grund, sonst Vorschlag", async () => {
    const { app, services } = await testApp();
    const none = await app.request("/api/wochenplan/einkauf", json("POST", {}));
    expect(none.status).toBe(422);
    expect((await none.json()).error).toMatch(/nichts/);
    services.cookbook.createRecipe({
      name: "Erfundene Suppe",
      servings: 3,
      ingredients: "1 Kürbis",
    });
    services.cookbook.addMeal({ date: todayIn("Europe/Berlin"), dish: "Erfundene Suppe" });
    const res = await app.request("/api/wochenplan/einkauf", json("POST", {}));
    expect(res.status).toBe(201);
    expect((await res.json()).items[0].name).toBe("Kürbis");
  });
});
