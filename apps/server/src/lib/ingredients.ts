/**
 * Zutatenzeilen lesen („200 g Mehl“, „1 1/2 EL Öl“, „2–3 Zwiebeln“, „Für den Teig:“).
 * Was nicht eindeutig zu lesen ist, bleibt Text ohne Menge: Es wird nie geraten und nie umgerechnet.
 */

export interface ParsedIngredient {
  /** Die Zeile, wie sie im Rezept stand */
  raw: string;
  /** Überschrift („Für den Teig:“) oder Zutat */
  kind: "heading" | "item";
  /** Name der Zutat (bei Überschriften der Titel) */
  name: string;
  /** Menge; bei Bereichen („2–3“) von … bis. Fehlt, wenn die Zeile keine Menge nennt. */
  min?: number;
  max?: number;
  /** Einheit in fester Schreibweise („g“, „EL“, „Dose“ …); fehlt bei Stückzahlen („2 Zwiebeln“) */
  unit?: string;
  /** Zusatz wie „ca.“ */
  approx?: boolean;
}

const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "¼": 0.25,
  "¾": 0.75,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};

/** Schreibweise der Einheit (kleingeschrieben, ohne Punkt) → feste Schreibweise */
const UNITS: Record<string, string> = {
  g: "g",
  gr: "g",
  gramm: "g",
  kg: "kg",
  kilo: "kg",
  mg: "mg",
  ml: "ml",
  cl: "cl",
  dl: "dl",
  l: "l",
  liter: "l",
  el: "EL",
  esslöffel: "EL",
  tl: "TL",
  teelöffel: "TL",
  prise: "Prise",
  prisen: "Prise",
  msp: "Msp.",
  messerspitze: "Msp.",
  stück: "Stück",
  stk: "Stück",
  st: "Stück",
  dose: "Dose",
  dosen: "Dose",
  pck: "Pck.",
  pckg: "Pck.",
  päckchen: "Pck.",
  packung: "Pck.",
  packungen: "Pck.",
  bund: "Bund",
  zehe: "Zehe",
  zehen: "Zehe",
  scheibe: "Scheibe",
  scheiben: "Scheibe",
  tasse: "Tasse",
  tassen: "Tasse",
  becher: "Becher",
  glas: "Glas",
  gläser: "Glas",
  kopf: "Kopf",
  köpfe: "Kopf",
  stange: "Stange",
  stangen: "Stange",
  handvoll: "Handvoll",
  zweig: "Zweig",
  zweige: "Zweig",
  blatt: "Blatt",
  blätter: "Blatt",
};

const NUM = String.raw`(?:\d*\s?[½¼¾⅓⅔⅛⅜⅝⅞]|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)`;
const RANGE_SEP = String.raw`\s*(?:-|–|—|bis)\s*`;
const AMOUNT = new RegExp(
  String.raw`^(?:(ca\.?|circa|etwa|ungefähr)\s+)?(${NUM})(?:${RANGE_SEP}(${NUM}))?`,
  "i",
);

function toNumber(token: string): number | null {
  const t = token.trim();
  // Brüche wie ½ oder 1½
  const frac = t.match(/^(\d*)\s?([½¼¾⅓⅔⅛⅜⅝⅞])$/);
  if (frac) return Number(frac[1] || 0) + (FRACTIONS[frac[2] as string] ?? 0);
  // gemischte Zahl „1 1/2“
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const d = Number(mixed[3]);
    return d === 0 ? null : Number(mixed[1]) + Number(mixed[2]) / d;
  }
  const slash = t.match(/^(\d+)\/(\d+)$/);
  if (slash) {
    const d = Number(slash[2]);
    return d === 0 ? null : Number(slash[1]) / d;
  }
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function readUnit(rest: string): { unit?: string; rest: string } {
  const m = rest.match(/^([A-Za-zÄÖÜäöüß]+)\.?(?=\s|$|\()/);
  if (!m) return { rest };
  const unit = UNITS[(m[1] as string).toLowerCase()];
  if (!unit) return { rest };
  return { unit, rest: rest.slice(m[0].length).trim() };
}

/** Eine Zeile lesen; leere Zeilen liefern `null`. */
export function parseIngredientLine(line: string): ParsedIngredient | null {
  const raw = line.replace(/\s+/g, " ").trim();
  if (!raw) return null;

  // Überschrift: „## Teig“ oder „Für den Teig:“
  const heading = raw.match(/^#{1,6}\s*(.+)$/);
  if (heading)
    return { raw, kind: "heading", name: (heading[1] as string).replace(/:$/, "").trim() };
  if (raw.endsWith(":") && !/^\d/.test(raw)) {
    return { raw, kind: "heading", name: raw.slice(0, -1).trim() };
  }

  const text = raw.replace(/^[-•*]\s+/, "");
  const m = text.match(AMOUNT);
  if (!m) return { raw, kind: "item", name: text };

  const min = toNumber(m[2] as string);
  const max = m[3] ? toNumber(m[3]) : min;
  if (min === null || max === null || min < 0 || max < min) {
    return { raw, kind: "item", name: text };
  }
  const after = text.slice(m[0].length).trim();
  const { unit, rest } = readUnit(after);
  const name = rest || after;
  if (!name) return { raw, kind: "item", name: text };
  return {
    raw,
    kind: "item",
    name,
    min,
    max,
    ...(unit ? { unit } : {}),
    ...(m[1] ? { approx: true } : {}),
  };
}

/** Ganzen Zutatentext (eine Zutat pro Zeile) lesen. */
export function parseIngredients(text: string): ParsedIngredient[] {
  return text
    .split(/\r?\n/)
    .map(parseIngredientLine)
    .filter((x): x is ParsedIngredient => x !== null);
}

/** Zahl in deutscher Schreibweise („1,5“), ohne überflüssige Nullen. */
export function formatNumber(n: number): string {
  const r = Math.round(n * 100) / 100;
  return r.toLocaleString("de-DE", { maximumFractionDigits: 2 });
}

/** Menge sinnvoll runden: Gramm/Milliliter auf 5, Löffel auf Viertel, Stückzahlen auf Halbe. */
function roundAmount(n: number, unit: string | undefined): number {
  if (unit === "g" || unit === "ml") {
    if (n >= 100) return Math.round(n / 5) * 5;
    return Math.round(n);
  }
  if (unit === "mg") return Math.round(n);
  if (unit === "kg" || unit === "l") return Math.round(n * 100) / 100;
  if (
    unit === "EL" ||
    unit === "TL" ||
    unit === "Msp." ||
    unit === "Prise" ||
    unit === "cl" ||
    unit === "dl"
  ) {
    return Math.round(n * 4) / 4;
  }
  return Math.round(n * 2) / 2;
}

/** Zutat auf eine andere Portionenzahl umrechnen (Faktor = gewünscht / Grundmenge). Zeilen ohne Menge bleiben. */
export function scaleIngredient(p: ParsedIngredient, factor: number): ParsedIngredient {
  if (p.kind !== "item" || p.min === undefined || p.max === undefined) return p;
  const min = roundAmount(p.min * factor, p.unit);
  const max = roundAmount(p.max * factor, p.unit);
  return { ...p, min, max: Math.max(min, max) };
}

/** Zutat als Zeile schreiben („200 g Mehl“, „2–3 Zwiebeln“). Ohne Menge gilt die Originalzeile. */
export function formatIngredient(p: ParsedIngredient): string {
  if (p.kind === "heading") return `${p.name}:`;
  if (p.min === undefined || p.max === undefined) return p.raw.replace(/^[-•*]\s+/, "");
  const amount =
    p.max !== p.min ? `${formatNumber(p.min)}–${formatNumber(p.max)}` : formatNumber(p.min);
  return `${p.approx ? "ca. " : ""}${amount}${p.unit ? ` ${p.unit}` : ""} ${p.name}`;
}

/** Menge als Text („200 g“, „2–3“, „1,5 EL“), ohne Namen. Ohne Menge: `null`. */
export function quantityText(p: ParsedIngredient): string | null {
  if (p.kind !== "item" || p.min === undefined || p.max === undefined) return null;
  const amount =
    p.max !== p.min ? `${formatNumber(p.min)}–${formatNumber(p.max)}` : formatNumber(p.min);
  return `${p.approx ? "ca. " : ""}${amount}${p.unit ? ` ${p.unit}` : ""}`;
}

/** Name fürs Einkaufen: ohne „à“, Klammern und Zubereitung nach dem Komma („Zwiebel, fein gewürfelt“ → „Zwiebel“). */
export function shoppingName(p: ParsedIngredient): string {
  const cleaned = p.name
    .replace(/^à\s+/i, "")
    .replace(/\([^)]*\)/g, " ")
    .split(",")[0]
    ?.replace(/\s+/g, " ")
    .trim();
  return cleaned || p.name.trim();
}

/**
 * Zwei Mengentexte addieren („200 g“ + „100 g“ = „300 g“). Nur bei gleicher Einheit und wenn beide lesbar
 * sind; sonst `null` (dann bleiben es zwei Zeilen, es wird nie überschrieben).
 */
export function addQuantities(a: string, b: string): string | null {
  const pa = parseIngredientLine(`${a} Zutat`);
  const pb = parseIngredientLine(`${b} Zutat`);
  if (!pa || !pb) return null;
  if (pa.min === undefined || pb.min === undefined) return null;
  if (pa.name !== "Zutat" || pb.name !== "Zutat") return null;
  if (pa.unit !== pb.unit) return null;
  const sum: ParsedIngredient = {
    ...pa,
    min: (pa.min ?? 0) + (pb.min ?? 0),
    max: (pa.max ?? 0) + (pb.max ?? 0),
    approx: pa.approx || pb.approx || undefined,
  };
  return quantityText(sum);
}
