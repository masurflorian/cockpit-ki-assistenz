import { IsoDateSchema } from "@cockpit/shared";
import type { Hono } from "hono";
import { z } from "zod";
import { body } from "./lib/body.js";
import { addDays, todayIn } from "./lib/time.js";
import { RECIPE_KINDS } from "./modules/cookbook.js";
import { buildWeekShopping } from "./modules/meal-plan.js";
import { buildShoppingPick } from "./modules/shopping-plan.js";
import type { Services } from "./services.js";
import { getSetting } from "./settings.js";

/**
 * Essen & Einkaufen: Kochbuch und Wochenplan für die Oberfläche. Einkauf aus Rezept bzw. für die Woche legt
 * denselben Vorschlag an wie Friedas Werkzeuge; die Auswahl bestätigt Tom über `/proposals/:id/accept`.
 */
export function essenRoutes(api: Hono, s: Services) {
  api.get("/rezepte", (c) => c.json(s.cookbook.recipes()));
  api.get("/rezepte/:id", (c) => c.json(s.cookbook.recipe(c.req.param("id"))));
  api.patch("/rezepte/:id", async (c) => {
    const patch = await body(
      c,
      z.object({
        name: z.string().trim().min(1).max(500).optional(),
        kind: z.enum(RECIPE_KINDS).nullable().optional(),
        servings: z.number().int().min(1).max(50).nullable().optional(),
        rating: z.number().int().min(1).max(5).nullable().optional(),
        notes: z.string().max(10_000).optional(),
      }),
    );
    return c.json(s.cookbook.updateRecipe(c.req.param("id"), patch).recipe);
  });
  api.delete("/rezepte/:id", (c) => {
    s.cookbook.removeRecipe(c.req.param("id"));
    return c.body(null, 204);
  });
  // Gekocht ohne Wochenplan-Eintrag (Knopf im Rezept): zählt im Kochbuch, hakt einen Plan von heute mit ab
  api.post("/rezepte/:id/gekocht", (c) => {
    const r = s.cookbook.recipe(c.req.param("id"));
    s.cookbook.cooked(r.name, todayIn(s.timeZone));
    return c.json(s.cookbook.recipe(r.id));
  });
  api.post("/rezepte/:id/einkauf", async (c) => {
    const b = await body(c, z.object({ portionen: z.number().int().min(1).max(50).optional() }));
    const r = s.cookbook.recipe(c.req.param("id"));
    const payload = buildShoppingPick({
      recipeName: r.name,
      zutaten: r.ingredients,
      grundPortionen: r.servings && r.servings > 0 ? r.servings : null,
      portionen: b.portionen ?? null,
      pantry: new Set(getSetting(s.db, "pantry").names),
      onList: (name) => s.shopping.onList(name),
    });
    const p = s.proposals.create("shopping", null, payload as never);
    return c.json({ proposalId: p.id, ...payload }, 201);
  });

  // Wochenplan: Standard ist die laufende Woche (Montag bis Sonntag)
  api.get("/wochenplan", (c) => {
    const today = todayIn(s.timeZone);
    const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
    const von = IsoDateSchema.safeParse(c.req.query("von")).data ?? monday;
    const bis = IsoDateSchema.safeParse(c.req.query("bis")).data ?? addDays(von, 6);
    return c.json({ von, bis, heute: today, meals: s.cookbook.meals(von, bis) });
  });
  api.post("/wochenplan", async (c) => {
    const b = await body(
      c,
      z.object({
        date: IsoDateSchema,
        dish: z.string().trim().min(1).max(200),
        recipeId: z.string().nullable().optional(),
        servings: z.number().int().min(1).max(50).nullable().optional(),
      }),
    );
    return c.json(s.cookbook.addMeal(b).meal, 201);
  });
  api.patch("/wochenplan/:id", async (c) => {
    const b = await body(
      c,
      z.object({
        dish: z.string().trim().min(1).max(200).optional(),
        recipeId: z.string().nullable().optional(),
        servings: z.number().int().min(1).max(50).nullable().optional(),
      }),
    );
    return c.json(s.cookbook.updateMeal(c.req.param("id"), b).meal);
  });
  api.delete("/wochenplan/:id", (c) => {
    s.cookbook.removeMeal(c.req.param("id"));
    return c.body(null, 204);
  });
  api.post("/wochenplan/:id/gekocht", async (c) => {
    const b = await body(c, z.object({ gekocht: z.boolean() }));
    const m = s.cookbook.meal(c.req.param("id"));
    if (b.gekocht) s.cookbook.cooked(m.dish, m.date);
    else s.cookbook.uncook(m.id);
    return c.json(s.cookbook.meal(m.id));
  });
  api.post("/wochenplan/einkauf", async (c) => {
    const b = await body(c, z.object({ tage: z.number().int().min(1).max(14).optional() }));
    const w = buildWeekShopping(
      { db: s.db, cookbook: s.cookbook, shopping: s.shopping, timeZone: s.timeZone },
      b.tage ?? 7,
    );
    if (!w.ok) return c.json({ error: w.fehler, ohneRezept: w.ohneRezept ?? [] }, 422);
    const p = s.proposals.create("shopping", null, w.payload as never);
    return c.json({ proposalId: p.id, ...w.payload, ohneRezept: w.ohneRezept }, 201);
  });
}
