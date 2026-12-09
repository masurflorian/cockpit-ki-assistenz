import type { Db } from "../db/index.js";
import { todayIn } from "../lib/time.js";
import { getSetting } from "../settings.js";
import type { CookbookService, Recipe } from "./cookbook.js";
import type { ShoppingService } from "./shopping.js";
import { buildShoppingPick, mergePicks, type ShoppingPickPayload } from "./shopping-plan.js";

const DEFAULT_PORTIONEN = 3;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export interface MealPlanDeps {
  db: Db;
  cookbook: CookbookService;
  shopping: ShoppingService;
  timeZone: string;
}

export type WeekShopping =
  | { ok: true; payload: ShoppingPickPayload; gerichte: string[]; ohneRezept: string[] }
  | { ok: false; fehler: string; ohneRezept?: string[]; ohneZutaten?: string[] };

/**
 * Einkauf für die nächsten Tage: liest die noch nicht gekochten Essen des Wochenplans, nimmt das verknüpfte
 * Rezept oder sucht es im Kochbuch über den Namen, rechnet auf die Portionen um und führt alle Zutaten zu einer Auswahlliste zusammen.
 */
export function buildWeekShopping(d: MealPlanDeps, days = 7): WeekShopping {
  const today = todayIn(d.timeZone);
  const until = addDays(today, days - 1);
  const planned = d.cookbook.meals(today, until).filter((m) => !m.cooked);
  if (planned.length === 0) {
    return {
      ok: false,
      fehler: `Im Wochenplan steht bis ${dm(until)} nichts, was noch zu kochen ist.`,
    };
  }

  const picks: ShoppingPickPayload[] = [];
  const ohneRezept: string[] = [];
  const ohneZutaten: string[] = [];
  const pantry = new Set(getSetting(d.db, "pantry").names);
  for (const e of planned) {
    const gericht = e.dish.trim();
    // Verknüpftes Rezept hat Vorrang vor dem Namen
    const found = e.recipeId ? [d.cookbook.recipe(e.recipeId)] : d.cookbook.recipesNamed(gericht);
    if (found.length !== 1) {
      ohneRezept.push(gericht || "(ohne Namen)");
      continue;
    }
    const rec = found[0] as Recipe;
    if (!rec.ingredients.trim()) {
      ohneZutaten.push(gericht);
      continue;
    }
    picks.push(
      buildShoppingPick({
        recipeName: gericht,
        zutaten: rec.ingredients,
        grundPortionen: rec.servings && rec.servings > 0 ? rec.servings : null,
        portionen: e.servings && e.servings > 0 ? e.servings : DEFAULT_PORTIONEN,
        pantry,
        onList: (n) => d.shopping.onList(n),
      }),
    );
  }
  if (picks.length === 0) {
    return {
      ok: false,
      fehler: "Zu keinem geplanten Essen gibt es ein Rezept mit Zutaten im Kochbuch.",
      ohneRezept,
      ohneZutaten,
    };
  }
  const extra: string[] = [];
  if (ohneRezept.length > 0)
    extra.push(`Kein Rezept im Kochbuch (nicht dabei): ${ohneRezept.join(", ")}.`);
  if (ohneZutaten.length > 0)
    extra.push(`Rezept ohne Zutaten (nicht dabei): ${ohneZutaten.join(", ")}.`);
  return {
    ok: true,
    payload: mergePicks(`Woche ${dm(today)}–${dm(until)}`, picks, extra),
    gerichte: picks.map((p) => p.recipeName),
    ohneRezept,
  };
}
