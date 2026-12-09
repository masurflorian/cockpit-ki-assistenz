/** Zeilen eines Rezepts für die Anzeige zerlegen (gespeichert ist Text, eine Zutat bzw. ein Schritt je Zeile). */

export type IngredientLine =
  | { kind: "head"; text: string }
  | { kind: "item"; name: string; qty: string };

const UNITS =
  "g|kg|mg|ml|l|cl|dl|EL|TL|Msp\\.?|Prise[n]?|Stück|Stk\\.?|Dose[n]?|Bund|Zehe[n]?|Pck\\.?|Päckchen|Becher|Tasse[n]?|Scheibe[n]?|Handvoll|Glas|Gläser";
const NUM = "(?:\\d+(?:[.,]\\d+)?|\\d+\\/\\d+|[½¼¾⅓⅔])(?:\\s*[–-]\\s*(?:\\d+(?:[.,]\\d+)?))?";
const QTY_RE = new RegExp(`^(${NUM}(?:\\s*(?:${UNITS})\\b)?)\\s+(.+)$`, "i");

export function ingredientLines(text: string): IngredientLine[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      if (/:$/.test(l) || l.startsWith("## "))
        return { kind: "head", text: l.replace(/^## /, "").replace(/:$/, "") };
      const m = QTY_RE.exec(l);
      return m
        ? { kind: "item", name: m[2] ?? l, qty: m[1] ?? "" }
        : { kind: "item", name: l, qty: "" };
    });
}

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Menge umrechnen (nur die führende Zahl; Brüche und Bereiche bleiben, wenn nicht eindeutig) */
export function scaleQty(qty: string, factor: number): string {
  if (factor === 1 || !qty) return qty;
  const m = /^(\d+(?:[.,]\d+)?)(.*)$/.exec(qty);
  if (!m || /[–-]/.test(m[2] ?? "")) return qty;
  return fmt(Number.parseFloat((m[1] ?? "0").replace(",", ".")) * factor) + (m[2] ?? "");
}

export type StepLine = { kind: "head"; text: string } | { kind: "step"; n: number; text: string };

export function stepLines(text: string): StepLine[] {
  let n = 0;
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) =>
      l.startsWith("## ") ? { kind: "head", text: l.slice(3) } : { kind: "step", n: ++n, text: l },
    );
}
