import { parseIngredients } from "../lib/ingredients.js";
import { veganHints } from "../lib/vegan.js";
import { RECIPE_LIMITS, type RecipeInput } from "./cookbook.js";
import type { ResearchResult } from "./research-agent.js";

/** Rezept, wie es die Recherche liefert (oder später die Bilderkennung) */
export type RecipeSource = NonNullable<ResearchResult["rezept"]>;

/** Inhalt eines Vorschlags `recipe`: fertiges Rezept fürs Kochbuch plus Angaben für die Karte */
export interface RecipePayload {
  recipe: RecipeInput;
  title: string;
  portionen: number | null;
  zeitMin: number | null;
  zutatenCount: number;
  schritteCount: number;
  /** Zutaten, die vermutlich nicht vegan sind (nur Hinweis) */
  vegan: string[];
  /** Felder, die gekürzt werden mussten (Original steht an der Quelle) */
  truncated: string[];
  /** Zutaten ohne erkennbare Menge (werden nicht umgerechnet) */
  ohneMenge: number;
  sourceHost: string | null;
  /** Ein Rezept mit diesem Namen gibt es schon im Kochbuch */
  duplicate: boolean;
}

/** Zeilen so lange von hinten abschneiden, bis der Text ins Feld passt. */
function fitLines(lines: string[], max: number): { text: string; cut: boolean } {
  let used = lines.length;
  let text = lines.slice(0, used).join("\n");
  while (text.length > max && used > 0) {
    used--;
    text = lines.slice(0, used).join("\n");
  }
  return { text, cut: used < lines.length };
}

const host = (url: string): string | null => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

/**
 * Aus einem fertigen Rezept die Kochbuch-Zeile machen. Das passiert im Code: Zutaten und Schritte gehen
 * nicht durch das Modell, damit nichts verloren geht oder dazuerfunden wird.
 */
export function buildRecipe(
  src: RecipeSource,
  opts: {
    abgerufenAm: string;
    /** Namen, die es im Kochbuch schon gibt (Kleinbuchstaben) */
    existingNames?: Set<string>;
  },
): RecipePayload {
  const truncated: string[] = [];

  const zutatenLines = src.zutaten.map((z) => z.replace(/\s+/g, " ").trim()).filter(Boolean);
  const zutaten = fitLines(zutatenLines, RECIPE_LIMITS.longtext);
  if (zutaten.cut) truncated.push("Zutaten");

  const stepLines: string[] = [];
  if (src.abschnitte && src.abschnitte.length > 0) {
    for (const a of src.abschnitte) {
      if (a.titel) stepLines.push(`## ${a.titel}`);
      stepLines.push(...a.schritte);
    }
  } else {
    stepLines.push(...src.schritte);
  }
  const cleanSteps = stepLines.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const schritte = fitLines(cleanSteps, RECIPE_LIMITS.longtext);
  if (schritte.cut) truncated.push("Schritte");

  const zeit =
    src.gesamtMin ??
    (src.vorbereitungMin || src.kochenMin
      ? (src.vorbereitungMin ?? 0) + (src.kochenMin ?? 0)
      : undefined);

  const notiz = [
    `Gelesen am ${opts.abgerufenAm}.`,
    truncated.length > 0 ? `Gekürzt (${truncated.join(", ")}): vollständig an der Quelle.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const title = src.titel.replace(/\s+/g, " ").trim().slice(0, RECIPE_LIMITS.text) || "Rezept";
  const recipe: RecipeInput = {
    name: title,
    servings: src.portionen ?? null,
    totalMinutes: zeit ? Math.round(zeit) : null,
    ingredients: zutaten.text,
    steps: schritte.text,
    sourceUrl: src.url && src.url.length <= 500 ? src.url : null,
    notes: notiz,
  };

  const parsed = parseIngredients(zutaten.text);
  return {
    recipe,
    title,
    portionen: src.portionen ?? null,
    zeitMin: zeit ? Math.round(zeit) : null,
    zutatenCount: parsed.filter((p) => p.kind === "item").length,
    schritteCount: cleanSteps.filter((s) => !s.startsWith("## ")).length,
    vegan: veganHints(zutatenLines),
    truncated,
    ohneMenge: parsed.filter((p) => p.kind === "item" && p.min === undefined).length,
    sourceHost: src.url ? host(src.url) : null,
    duplicate: opts.existingNames?.has(title.toLocaleLowerCase("de")) ?? false,
  };
}
