import { IsoDateSchema } from "@cockpit/shared";
import { tool } from "ai";
import { z } from "zod";
import { addDays, todayIn } from "../lib/time.js";
import type { Change } from "../modules/activity.js";
import {
  type Meal,
  RECIPE_KINDS,
  RECIPE_LIMITS,
  type Recipe,
  type RecipeInput,
} from "../modules/cookbook.js";
import { buildWeekShopping } from "../modules/meal-plan.js";
import type { ToolContext, ToolName } from "./tools.js";

type Log = (name: ToolName, input: unknown, summary: string, changes: Change[]) => string | null;

const shortMeal = (m: Meal) => ({
  id: m.id,
  tag: m.date,
  gericht: m.dish,
  rezeptId: m.recipeId,
  portionen: m.servings,
  gekocht: m.cooked,
  rueckmeldung: m.feedback,
});

const shortRecipe = (r: Recipe) => ({
  id: r.id,
  name: r.name,
  art: r.kind,
  portionen: r.servings,
  zeitMin: r.totalMinutes,
  bewertung: r.rating,
  zuletztGekocht: r.lastCookedOn,
  anzahlGekocht: r.cookedCount,
});

/** Werkzeuge für Kochbuch und Wochenplan: ansehen, planen, Einkauf für die Woche, „gekocht“ melden. */
export function buildMealTools(ctx: ToolContext, log: Log) {
  const { services: s } = ctx;

  return {
    rezepte_auflisten: tool({
      description:
        "Listet die Rezepte im Kochbuch (Name, Art, Portionen, Zeit, Bewertung, zuletzt gekocht) mit ID. Optional nach einem Teil des Namens filtern.",
      inputSchema: z.object({ suche: z.string().max(200).optional() }),
      execute: async ({ suche }) => {
        const q = suche?.trim().toLocaleLowerCase("de");
        return s.cookbook
          .recipes()
          .filter((r) => !q || r.name.toLocaleLowerCase("de").includes(q))
          .slice(0, 80)
          .map(shortRecipe);
      },
    }),

    rezept_ansehen: tool({
      description: "Zeigt ein Rezept aus dem Kochbuch vollständig (Zutaten, Schritte, Notiz).",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const r = s.cookbook.recipe(id);
        return {
          ...shortRecipe(r),
          zutaten: r.ingredients,
          schritte: r.steps,
          quelle: r.sourceUrl,
          notiz: r.notes,
        };
      },
    }),

    rezept_anlegen: tool({
      description:
        "Legt ein Rezept direkt im Kochbuch an, wenn Tom es so will: aus seinen eigenen Worten, einer Sprachnachricht, einer Notiz oder etwas Geteiltem. Zutaten: eine pro Zeile mit Menge („250 g rote Linsen“). Schritte: einer pro Zeile. Nichts dazuerfinden, was nicht genannt wurde; fehlende Angaben weglassen. Für Rezepte aus dem Netz (Link) bleibt rezept_vorschlagen über die Recherche der Weg.",
      inputSchema: z.object({
        name: z.string().min(1).max(RECIPE_LIMITS.text),
        art: z.enum(RECIPE_KINDS).optional(),
        portionen: z.number().int().min(1).max(100).optional(),
        zeitMin: z.number().int().min(1).max(10_000).optional(),
        zutaten: z.string().max(RECIPE_LIMITS.longtext).optional(),
        schritte: z.string().max(RECIPE_LIMITS.longtext).optional(),
        notiz: z.string().max(RECIPE_LIMITS.longtext).optional(),
        quelle: z.string().url().max(500).optional().describe("Link, falls es eine Quelle gibt"),
      }),
      execute: async (i) => {
        const name = i.name.trim();
        const twin = s.cookbook.recipesNamed(name)[0];
        if (twin)
          return {
            fehler: `Ein Rezept „${twin.name}“ gibt es schon (id ${twin.id}). Zum Ändern rezept_aendern nehmen oder einen anderen Namen wählen.`,
          };
        const r = s.cookbook.createRecipe({
          name,
          kind: i.art ?? null,
          servings: i.portionen ?? null,
          totalMinutes: i.zeitMin ?? null,
          ingredients: i.zutaten?.trim() ?? "",
          steps: i.schritte?.trim() ?? "",
          notes: i.notiz?.trim() ?? "",
          sourceUrl: i.quelle ?? null,
        });
        const logId = log("rezept_anlegen", i, `Rezept angelegt: ${r.recipe.name}`, r.changes);
        return { ok: true, id: r.recipe.id, name: r.recipe.name, logId };
      },
    }),

    rezept_aendern: tool({
      description:
        "Ändert ein Rezept im Kochbuch auf Toms Wunsch (z. B. vegane Zutaten, mehr Salz, andere Portionen). Vorher rezept_ansehen. Zutaten, Schritte und Notiz ersetzen den bisherigen Text: immer den vollständigen neuen Text schicken (eine Zutat bzw. ein Schritt pro Zeile), unveränderte Zeilen wörtlich übernehmen. Nur mitschicken, was sich ändert.",
      inputSchema: z.object({
        id: z.string(),
        name: z.string().min(1).max(RECIPE_LIMITS.text).optional(),
        art: z.enum(RECIPE_KINDS).optional(),
        portionen: z.number().int().min(1).max(100).optional(),
        zeitMin: z.number().int().min(1).max(10_000).optional(),
        zutaten: z.string().max(RECIPE_LIMITS.longtext).optional(),
        schritte: z.string().max(RECIPE_LIMITS.longtext).optional(),
        notiz: z.string().max(RECIPE_LIMITS.longtext).optional(),
      }),
      execute: async (i) => {
        const patch: Partial<RecipeInput> = {};
        if (i.name !== undefined) patch.name = i.name.trim();
        if (i.art !== undefined) patch.kind = i.art;
        if (i.portionen !== undefined) patch.servings = i.portionen;
        if (i.zeitMin !== undefined) patch.totalMinutes = i.zeitMin;
        if (i.zutaten !== undefined) patch.ingredients = i.zutaten.trim();
        if (i.schritte !== undefined) patch.steps = i.schritte.trim();
        if (i.notiz !== undefined) patch.notes = i.notiz.trim();
        if (Object.keys(patch).length === 0) return { fehler: "Nichts zu ändern angegeben." };
        const r = s.cookbook.updateRecipe(i.id, patch);
        const logId = log("rezept_aendern", i, `Rezept geändert: ${r.recipe.name}`, r.changes);
        return {
          ok: true,
          id: r.recipe.id,
          name: r.recipe.name,
          geaendert: Object.keys(i).filter((k) => k !== "id"),
          logId,
        };
      },
    }),

    wochenplan_ansehen: tool({
      description:
        "Zeigt den Wochenplan (geplante Essen) im Zeitraum, Standard heute bis in 7 Tagen, mit ID.",
      inputSchema: z.object({
        von: IsoDateSchema.optional(),
        bis: IsoDateSchema.optional().describe("Letzter Tag (inklusive)"),
      }),
      execute: async ({ von, bis }) => {
        const from = von ?? todayIn(s.timeZone);
        return s.cookbook.meals(from, bis ?? addDays(from, 7)).map(shortMeal);
      },
    }),

    essen_planen: tool({
      description:
        "Trägt ein Essen in den Wochenplan ein. Gibt es im Kochbuch genau ein Rezept mit diesem Namen, wird es verknüpft. Tag als JJJJ-MM-TT (relativ zum heutigen Datum berechnen).",
      inputSchema: z.object({
        tag: IsoDateSchema,
        gericht: z.string().min(1).max(200),
        rezeptId: z.string().optional().describe("Nur wenn bekannt (aus rezepte_auflisten)"),
        portionen: z.number().int().min(1).max(50).optional(),
      }),
      execute: async (i) => {
        const named = i.rezeptId ? [] : s.cookbook.recipesNamed(i.gericht);
        const recipeId = i.rezeptId ?? (named.length === 1 ? named[0]?.id : undefined);
        const r = s.cookbook.addMeal({
          date: i.tag,
          dish: i.gericht,
          recipeId: recipeId ?? null,
          servings: i.portionen ?? null,
        });
        log("essen_planen", i, `Essen geplant: ${i.gericht} (${i.tag})`, r.changes);
        return shortMeal(r.meal);
      },
    }),

    essen_entfernen: tool({
      description: "Entfernt ein Essen aus dem Wochenplan (ID aus wochenplan_ansehen).",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const m = s.cookbook.meal(id);
        const r = s.cookbook.removeMeal(id);
        log("essen_entfernen", { id }, `Essen entfernt: ${m.dish} (${m.date})`, r.changes);
        return { entfernt: m.dish, tag: m.date };
      },
    }),

    woche_einkauf_vorschlagen: tool({
      description:
        "Schlägt den Einkauf für die nächsten Tage vor: Die App liest die noch nicht gekochten Einträge des Wochenplans, sucht die Rezepte im Kochbuch, rechnet auf die Portionen um und führt alle Zutaten in EINER Abhakliste zusammen. Tom wählt ab, was er schon hat, und bestätigt. Du setzt nichts selbst auf die Liste.",
      inputSchema: z.object({
        tage: z
          .number()
          .int()
          .min(1)
          .max(14)
          .optional()
          .describe("Wie viele Tage ab heute (Standard 7)"),
      }),
      execute: async ({ tage }) => {
        const w = buildWeekShopping(
          { db: ctx.db, cookbook: s.cookbook, shopping: s.shopping, timeZone: s.timeZone },
          tage ?? 7,
        );
        if (!w.ok) {
          const { ok: _ok, ...rest } = w;
          return rest;
        }
        const { payload, gerichte, ohneRezept } = w;
        const created = s.proposals.create("shopping", ctx.sessionId, payload as never);
        ctx.writer?.write({
          type: "data-shoppingPick",
          id: created.id,
          data: { proposalId: created.id, ...payload },
        } as never);
        return {
          wartetAufFreigabe: true,
          proposalId: created.id,
          gerichte,
          ohneRezept,
          hinweis:
            "Die Karte ist sichtbar. Tom wählt ab, was er schon hat, und bestätigt. Sag kurz, für welche Essen du es zusammengestellt hast, und nenne Essen ohne Rezept.",
        };
      },
    }),

    gekocht_melden: tool({
      description:
        "Meldet, dass ein Gericht gekocht wurde (z. B. nach der Rückfrage am Abend): setzt im Kochbuch „zuletzt gekocht“, trägt eine Bewertung (1 bis 5) und eine Notiz ein und hakt den Wochenplan-Eintrag dieses Tages ab. Frag Tom vorher nach Bewertung und Notiz; erfinde beides nie.",
      inputSchema: z.object({
        gericht: z.string().min(1).max(200).describe("Name des Gerichts"),
        tag: IsoDateSchema.optional().describe("JJJJ-MM-TT; ohne Angabe heute"),
        bewertung: z.number().int().min(1).max(5).optional(),
        notiz: z.string().max(500).optional(),
      }),
      execute: async ({ gericht, tag, bewertung, notiz }) => {
        const day = tag ?? todayIn(s.timeZone);
        const { changes, done } = s.cookbook.cooked(gericht, day, bewertung, notiz);
        if (changes.length === 0) return { fehler: "Nichts eingetragen.", details: done };
        const logId = log(
          "gekocht_melden",
          { gericht, tag: day, bewertung, notiz },
          `„${gericht}“ als gekocht gemeldet`,
          changes,
        );
        return { ok: true, eingetragen: done, logId };
      },
    }),
  };
}
