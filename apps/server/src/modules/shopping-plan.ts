import {
  addQuantities,
  parseIngredients,
  quantityText,
  scaleIngredient,
  shoppingName,
} from "../lib/ingredients.js";

/** Eine Zutat auf der Auswahlkarte „Einkauf aus Rezept“ */
export interface ShoppingPickItem {
  name: string;
  quantity: string | null;
  /** Zeile, wie sie im Rezept stand (zum Nachlesen) */
  original: string;
  /** Voreinstellung: kaufen (false = laut letzter Auswahl vorrätig) */
  selected: boolean;
  /** Steht schon auf der Liste, mit dieser Menge */
  onList: string | null;
}

/** Inhalt eines Vorschlags `shopping` */
export interface ShoppingPickPayload {
  recipeName: string;
  portionen: number | null;
  grundPortionen: number | null;
  /** Umrechnungsfaktor, 1 = unverändert */
  factor: number;
  items: ShoppingPickItem[];
  hinweise: string[];
}

export const MAX_PICK_ITEMS = 60;

const norm = (s: string) => s.trim().toLocaleLowerCase("de");

/**
 * Aus dem Zutatentext eines Rezepts die Auswahlliste bauen: Überschriften fallen weg, Mengen werden auf die
 * gewünschten Portionen umgerechnet (nur wenn die Grundmenge des Rezepts bekannt ist; sonst nie geraten).
 */
export function buildShoppingPick(opts: {
  recipeName: string;
  zutaten: string;
  grundPortionen: number | null;
  portionen: number | null;
  pantry: Set<string>;
  onList: (name: string) => { quantity: string | null } | null;
}): ShoppingPickPayload {
  const hinweise: string[] = [];
  let factor = 1;
  if (opts.portionen && opts.grundPortionen && opts.portionen !== opts.grundPortionen) {
    factor = opts.portionen / opts.grundPortionen;
    if (factor > 2 || factor < 0.5) {
      hinweise.push("Starke Umrechnung: Gewürze und Salz bitte nach Geschmack prüfen.");
    }
  } else if (opts.portionen && !opts.grundPortionen) {
    hinweise.push(
      "Das Rezept nennt keine Portionen: Mengen sind nicht umgerechnet, sondern wie im Rezept.",
    );
  }

  const parsed = parseIngredients(opts.zutaten).filter((p) => p.kind === "item");
  const items: ShoppingPickItem[] = [];
  const seen = new Map<string, ShoppingPickItem>();
  for (const p of parsed) {
    const scaled = scaleIngredient(p, factor);
    const name = shoppingName(p);
    const quantity = quantityText(scaled);
    const key = norm(name);
    const dup = seen.get(key);
    if (dup && quantity && dup.quantity) {
      // doppelte Zutat in zwei Abschnitten: Mengen zusammenzählen, wenn die Einheit passt
      const sum = addQuantities(dup.quantity, quantity);
      if (sum) {
        dup.quantity = sum;
        dup.original = `${dup.original}; ${p.raw}`;
        continue;
      }
    }
    const here = opts.onList(name);
    const item: ShoppingPickItem = {
      name,
      quantity,
      original: p.raw,
      selected: !opts.pantry.has(key),
      onList: here ? (here.quantity ?? "ohne Menge") : null,
    };
    items.push(item);
    if (!dup) seen.set(key, item);
  }
  if (items.length > MAX_PICK_ITEMS) {
    hinweise.push(`Nur die ersten ${MAX_PICK_ITEMS} Zutaten übernommen.`);
    items.length = MAX_PICK_ITEMS;
  }
  return {
    recipeName: opts.recipeName,
    portionen: opts.portionen,
    grundPortionen: opts.grundPortionen,
    factor: Math.round(factor * 100) / 100,
    items,
    hinweise,
  };
}

/**
 * Mehrere Rezepte zu einer Auswahlliste zusammenlegen (Einkauf für die Woche): gleiche Zutat mit gleicher
 * Einheit wird addiert, sonst bleibt es eine eigene Zeile. Die Vorauswahl gilt, sobald eine Quelle „kaufen“ sagt.
 */
export function mergePicks(
  title: string,
  picks: ShoppingPickPayload[],
  extraHinweise: string[] = [],
): ShoppingPickPayload {
  const items: ShoppingPickItem[] = [];
  const index = new Map<string, ShoppingPickItem[]>();
  const hinweise = [...extraHinweise];
  for (const pick of picks) {
    for (const h of pick.hinweise) {
      const line = `${pick.recipeName}: ${h}`;
      if (!hinweise.includes(line)) hinweise.push(line);
    }
    for (const it of pick.items) {
      const key = norm(it.name);
      const same = index.get(key) ?? [];
      const target = same.find((x) => {
        if (!x.quantity || !it.quantity) return false;
        return addQuantities(x.quantity, it.quantity) !== null;
      });
      if (target?.quantity && it.quantity) {
        target.quantity = addQuantities(target.quantity, it.quantity);
        target.original = `${target.original}; ${it.original}`;
        target.selected = target.selected || it.selected;
        continue;
      }
      if (target && !it.quantity) continue;
      const copy = { ...it };
      items.push(copy);
      index.set(key, [...same, copy]);
    }
  }
  if (items.length > MAX_PICK_ITEMS) {
    hinweise.push(`Nur die ersten ${MAX_PICK_ITEMS} Zutaten übernommen.`);
    items.length = MAX_PICK_ITEMS;
  }
  return {
    recipeName: title,
    portionen: null,
    grundPortionen: null,
    factor: 1,
    items,
    hinweise,
  };
}
