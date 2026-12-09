import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { mealPlan, recipes } from "../db/schema.js";
import { notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

export type Recipe = typeof recipes.$inferSelect;
export type Meal = typeof mealPlan.$inferSelect;

export const RECIPE_KINDS = [
  "Hauptgericht",
  "Frühstück",
  "Snack",
  "Dessert",
  "Gebäck",
  "Beilage",
] as const;

/** Grenzen der Textfelder im Kochbuch */
export const RECIPE_LIMITS = { text: 500, longtext: 10_000 } as const;

export interface RecipeInput {
  name: string;
  kind?: string | null;
  servings?: number | null;
  totalMinutes?: number | null;
  ingredients?: string;
  steps?: string;
  sourceUrl?: string | null;
  rating?: number | null;
  notes?: string;
  lastCookedOn?: string | null;
  cookedCount?: number;
}

export interface MealInput {
  date: string;
  dish: string;
  recipeId?: string | null;
  servings?: number | null;
}

const lower = (x: string) => x.trim().toLocaleLowerCase("de");

/** Kochbuch und Wochenplan. Jede Änderung liefert `Change[]` für Rückgängig. */
export class CookbookService {
  constructor(private readonly db: Db) {}

  readonly recipeAdapter: EntityAdapter = {
    get: (id) => this.recipeRow(id),
    put: (row) => {
      const r = row as Recipe;
      this.db.insert(recipes).values(r).onConflictDoUpdate({ target: recipes.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(recipes).where(eq(recipes.id, id)).run();
    },
  };

  readonly mealAdapter: EntityAdapter = {
    get: (id) => this.mealRow(id),
    put: (row) => {
      const r = row as Meal;
      this.db.insert(mealPlan).values(r).onConflictDoUpdate({ target: mealPlan.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(mealPlan).where(eq(mealPlan.id, id)).run();
    },
  };

  private recipeRow(id: string) {
    return this.db.select().from(recipes).where(eq(recipes.id, id)).get();
  }

  private mealRow(id: string) {
    return this.db.select().from(mealPlan).where(eq(mealPlan.id, id)).get();
  }

  // ---------- Kochbuch ----------

  recipe(id: string): Recipe {
    const r = this.recipeRow(id);
    if (!r) throw notFound("Rezept");
    return r;
  }

  recipes(): Recipe[] {
    return this.db.select().from(recipes).orderBy(asc(recipes.name)).all();
  }

  /** Alle Rezepte mit genau diesem Namen (Groß-/Kleinschreibung egal) */
  recipesNamed(name: string): Recipe[] {
    return this.recipes().filter((r) => lower(r.name) === lower(name));
  }

  createRecipe(input: RecipeInput): { recipe: Recipe; changes: Change[] } {
    const now = nowIso();
    const id = newId();
    this.db
      .insert(recipes)
      .values({ ...input, name: input.name.trim(), id, createdAt: now, updatedAt: now })
      .run();
    const recipe = this.recipe(id);
    return {
      recipe,
      changes: [{ entityType: "recipe", entityId: id, before: null, after: recipe }],
    };
  }

  updateRecipe(id: string, patch: Partial<RecipeInput>): { recipe: Recipe; changes: Change[] } {
    const before = this.recipe(id);
    this.db
      .update(recipes)
      .set({ ...patch, updatedAt: nowIso() })
      .where(eq(recipes.id, id))
      .run();
    const recipe = this.recipe(id);
    return { recipe, changes: [{ entityType: "recipe", entityId: id, before, after: recipe }] };
  }

  /** Löscht ein Rezept; Wochenplan-Einträge behalten den Namen, verlieren aber die Verknüpfung. */
  removeRecipe(id: string): { changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.recipe(id);
      const changes: Change[] = [];
      for (const m of this.db.select().from(mealPlan).where(eq(mealPlan.recipeId, id)).all()) {
        changes.push(...this.updateMeal(m.id, { recipeId: null }).changes);
      }
      this.db.delete(recipes).where(eq(recipes.id, id)).run();
      changes.push({ entityType: "recipe", entityId: id, before, after: null });
      return { changes };
    });
  }

  // ---------- Wochenplan ----------

  meal(id: string): Meal {
    const r = this.mealRow(id);
    if (!r) throw notFound("Eintrag im Wochenplan");
    return r;
  }

  /** Essen von `from` bis `to` (beide inklusive), nach Datum */
  meals(from: string, to: string): Meal[] {
    return this.db
      .select()
      .from(mealPlan)
      .where(and(gte(mealPlan.date, from), lte(mealPlan.date, to)))
      .orderBy(asc(mealPlan.date), asc(mealPlan.createdAt))
      .all();
  }

  addMeal(input: MealInput): { meal: Meal; changes: Change[] } {
    if (input.recipeId) this.recipe(input.recipeId);
    const now = nowIso();
    const id = newId();
    this.db
      .insert(mealPlan)
      .values({ ...input, dish: input.dish.trim(), id, createdAt: now, updatedAt: now })
      .run();
    const meal = this.meal(id);
    return { meal, changes: [{ entityType: "meal", entityId: id, before: null, after: meal }] };
  }

  updateMeal(
    id: string,
    patch: Partial<MealInput> & { cooked?: boolean; feedback?: string | null },
  ): { meal: Meal; changes: Change[] } {
    const before = this.meal(id);
    if (patch.recipeId) this.recipe(patch.recipeId);
    this.db
      .update(mealPlan)
      .set({ ...patch, updatedAt: nowIso() })
      .where(eq(mealPlan.id, id))
      .run();
    const meal = this.meal(id);
    return { meal, changes: [{ entityType: "meal", entityId: id, before, after: meal }] };
  }

  removeMeal(id: string): { changes: Change[] } {
    const before = this.meal(id);
    this.db.delete(mealPlan).where(eq(mealPlan.id, id)).run();
    return { changes: [{ entityType: "meal", entityId: id, before, after: null }] };
  }

  /** „Gekocht“ zurücknehmen (Tipp auf „gekocht“ im Wochenplan): Haken weg, im Rezept einmal weniger gezählt. */
  uncook(mealId: string): { changes: Change[] } {
    return inTx(this.db, () => {
      const m = this.meal(mealId);
      if (!m.cooked) return { changes: [] };
      const changes = [...this.updateMeal(mealId, { cooked: false }).changes];
      if (m.recipeId) {
        const r = this.recipe(m.recipeId);
        changes.push(
          ...this.updateRecipe(r.id, { cookedCount: Math.max(0, r.cookedCount - 1) }).changes,
        );
      }
      return { changes };
    });
  }

  /**
   * „Gekocht“: hakt das Essen des Tages im Wochenplan ab und trägt im Rezept „zuletzt gekocht“, Bewertung
   * und Notiz ein. Ein verknüpftes Rezept hat Vorrang vor dem Namen.
   */
  cooked(
    dish: string,
    day: string,
    rating?: number,
    note?: string,
  ): { changes: Change[]; done: string[] } {
    return inTx(this.db, () => {
      const changes: Change[] = [];
      const done: string[] = [];
      const entry = this.meals(day, day).find((m) => lower(m.dish) === lower(dish));

      const hits = entry?.recipeId ? [this.recipe(entry.recipeId)] : this.recipesNamed(dish);
      let recipeId: string | undefined;
      if (hits.length === 1) {
        const rec = hits[0] as Recipe;
        recipeId = rec.id;
        const line = note?.trim()
          ? `Gekocht am ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}: ${note.trim()}`
          : "";
        const notes = line ? (rec.notes ? `${rec.notes}\n${line}` : line) : rec.notes;
        changes.push(
          ...this.updateRecipe(rec.id, {
            lastCookedOn: day,
            cookedCount: rec.cookedCount + 1,
            ...(rating ? { rating } : {}),
            ...(notes.length <= RECIPE_LIMITS.longtext ? { notes } : {}),
          }).changes,
        );
        done.push("im Kochbuch eingetragen");
      } else {
        done.push(
          hits.length === 0
            ? "kein Rezept mit diesem Namen im Kochbuch"
            : "mehrere Rezepte mit diesem Namen im Kochbuch, nichts eingetragen",
        );
      }

      if (entry) {
        const feedback = [rating ? `${rating} von 5` : "", note?.trim() ?? ""]
          .filter(Boolean)
          .join(". ");
        changes.push(
          ...this.updateMeal(entry.id, {
            cooked: true,
            ...(feedback ? { feedback } : {}),
            ...(recipeId && !entry.recipeId ? { recipeId } : {}),
          }).changes,
        );
        done.push("im Wochenplan abgehakt");
      } else {
        done.push("kein Wochenplan-Eintrag an diesem Tag");
      }
      return { changes, done };
    });
  }
}
