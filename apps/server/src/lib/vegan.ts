/**
 * Hinweis auf Zutaten, die vermutlich nicht vegan sind. Nur ein Hinweis auf der Karte, nie eine automatische
 * Änderung. Lieber ein Treffer zu viel als einer zu wenig, aber pflanzliche Formen („Hafermilch“, „vegane
 * Butter“, „Erdnussbutter“) schlagen nicht an.
 */

/** Wörter, die mit diesen Silben beginnen, sind pflanzlich (auch wenn „Milch“ oder „Butter“ drinsteckt). */
const PLANT_PREFIXES = [
  "hafer",
  "soja",
  "kokos",
  "mandel",
  "reis",
  "cashew",
  "erdnuss",
  "haselnuss",
  "nuss",
  "kakao",
  "shea",
  "pflanzen",
  "vegan",
  "sonnenblumen",
  "lupinen",
  "kichererbsen",
];

/** Steht so ein Wort in der Zeile, gilt die ganze Zeile als pflanzlich („vegane Sahne“, „Ei-Ersatz“). */
const PLANT_LINE = /\b(vegan\w*|pflanzlich\w*|ersatz|alternative)\b/i;

/** Lange Silben: jedes Wort, in dem sie vorkommen („Frischkäse“, „Hühnerbrühe“ …) */
const CONTAINS = [
  "fleisch",
  "käse",
  "kaese",
  "sahne",
  "butter",
  "milch",
  "joghurt",
  "jogurt",
  "quark",
  "honig",
  "speck",
  "schinken",
  "wurst",
  "fisch",
  "lachs",
  "thunfisch",
  "gelatine",
  "schmand",
  "mozzarella",
  "parmesan",
  "mascarpone",
  "ricotta",
  "garnele",
  "krabbe",
  "muschel",
  "sardelle",
  "anchovis",
  "schmalz",
  "salami",
  "bacon",
  "eigelb",
  "eiweiß",
  "eiweiss",
  "fraiche",
  "fraîche",
];

/** Kurze Silben: nur am Wortanfang, damit „Gehackte“, „Reis“ oder „Eis“ nicht anschlagen */
const STARTS = [
  "rind",
  "schwein",
  "hähnchen",
  "haehnchen",
  "hühn",
  "huhn",
  "hack",
  "pute",
  "truthahn",
  "lamm",
  "kalb",
  "ente",
  "gans",
  "feta",
  "gouda",
  "emmentaler",
  "eier",
];

/** Ganze Wörter */
const EXACT = new Set(["ei", "mett"]);

const words = (line: string) => line.match(/[A-Za-zÄÖÜäöüß-]+/g) ?? [];

/** Wörter einer Zeile, die auf nicht Veganes hindeuten (so geschrieben wie im Rezept). */
export function veganHints(lines: string[]): string[] {
  const found = new Map<string, string>();
  for (const line of lines) {
    if (PLANT_LINE.test(line)) continue;
    for (const w of words(line)) {
      const l = w.toLowerCase().replace(/^-+|-+$/g, "");
      if (l.length < 2) continue;
      if (PLANT_PREFIXES.some((p) => l.startsWith(p))) continue;
      const hit =
        EXACT.has(l) || STARTS.some((s) => l.startsWith(s)) || CONTAINS.some((s) => l.includes(s));
      if (hit && !found.has(l)) found.set(l, w.replace(/^-+|-+$/g, ""));
    }
  }
  return [...found.values()].slice(0, 8);
}
