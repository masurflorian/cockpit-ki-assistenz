import { describe, expect, it } from "vitest";
import {
  addQuantities,
  formatIngredient,
  parseIngredientLine,
  parseIngredients,
  quantityText,
  scaleIngredient,
  shoppingName,
} from "./ingredients.js";

// Nur erfundene Zeilen
const p = (s: string) =>
  parseIngredientLine(s) as NonNullable<ReturnType<typeof parseIngredientLine>>;

describe("Zutatenzeilen lesen", () => {
  it.each([
    ["200 g Mehl", { min: 200, max: 200, unit: "g", name: "Mehl" }],
    ["1 1/2 EL Öl", { min: 1.5, max: 1.5, unit: "EL", name: "Öl" }],
    ["½ TL Salz", { min: 0.5, max: 0.5, unit: "TL", name: "Salz" }],
    ["1½ Tassen Wasser", { min: 1.5, max: 1.5, unit: "Tasse", name: "Wasser" }],
    ["0,5 l Hafermilch", { min: 0.5, max: 0.5, unit: "l", name: "Hafermilch" }],
    ["2–3 Zwiebeln", { min: 2, max: 3, name: "Zwiebeln" }],
    ["2-3 EL Sojasauce", { min: 2, max: 3, unit: "EL", name: "Sojasauce" }],
    ["2 bis 3 Zehen Knoblauch", { min: 2, max: 3, unit: "Zehe", name: "Knoblauch" }],
    ["2 Dosen à 400 g Tomaten", { min: 2, max: 2, unit: "Dose", name: "à 400 g Tomaten" }],
    ["1 Prise Muskat", { min: 1, max: 1, unit: "Prise", name: "Muskat" }],
    ["- 250 ml Gemüsebrühe", { min: 250, max: 250, unit: "ml", name: "Gemüsebrühe" }],
  ])("%s", (line, want) => {
    expect(p(line)).toMatchObject({ kind: "item", ...want });
  });

  it("ca. wird gemerkt", () => {
    expect(p("ca. 500 g Kartoffeln")).toMatchObject({ min: 500, unit: "g", approx: true });
  });

  it("Zeilen ohne Menge bleiben Text ohne Menge (nie raten)", () => {
    for (const line of [
      "Salz",
      "Pfeffer nach Geschmack",
      "Saft von 1 Zitrone",
      "frische Kräuter",
    ]) {
      const r = p(line);
      expect(r.kind).toBe("item");
      expect(r.min).toBeUndefined();
    }
  });

  it("Gurken sind keine Gramm: Einheit nur als ganzes Wort", () => {
    expect(p("2 Gurken")).toMatchObject({ min: 2, name: "Gurken" });
    expect(p("2 Gurken").unit).toBeUndefined();
    expect(p("3 Tomaten").unit).toBeUndefined();
  });

  it("Zwischenüberschriften", () => {
    expect(p("Für den Teig:")).toMatchObject({ kind: "heading", name: "Für den Teig" });
    expect(p("## Füllung")).toMatchObject({ kind: "heading", name: "Füllung" });
  });

  it("leere Zeilen fallen weg, der Text wird zeilenweise gelesen", () => {
    expect(parseIngredientLine("   ")).toBeNull();
    expect(parseIngredients("Für den Teig:\n\n250 g Mehl\nSalz\r\n1 TL Zucker")).toHaveLength(4);
  });

  it("unsinnige Brüche zerstören nichts", () => {
    expect(p("3/0 TL Zimt").min).toBeUndefined();
    expect(p("5–2 g Hefe").min).toBeUndefined();
  });
});

describe("Umrechnen und Schreiben", () => {
  const out = (line: string, factor: number) => formatIngredient(scaleIngredient(p(line), factor));

  it("Gramm auf 5 gerundet, kleine Mengen ganz", () => {
    expect(out("250 g Mehl", 1.5)).toBe("375 g Mehl");
    expect(out("333 g Mehl", 1)).toBe("335 g Mehl");
    expect(out("40 g Zucker", 1.5)).toBe("60 g Zucker");
  });

  it("Löffel auf Viertel, Stückzahlen auf Halbe", () => {
    expect(out("1 EL Öl", 1.5)).toBe("1,5 EL Öl");
    expect(out("1 TL Zimt", 0.5)).toBe("0,5 TL Zimt");
    expect(out("2 Zwiebeln", 1.5)).toBe("3 Zwiebeln");
    expect(out("1 Zwiebel", 1.33)).toBe("1,5 Zwiebel");
  });

  it("Bereiche und ca. bleiben erhalten", () => {
    expect(out("2–3 Zwiebeln", 2)).toBe("4–6 Zwiebeln");
    expect(out("ca. 500 g Kartoffeln", 0.5)).toBe("ca. 250 g Kartoffeln");
  });

  it("Zeilen ohne Menge und Überschriften bleiben, wie sie sind", () => {
    expect(out("Salz", 3)).toBe("Salz");
    expect(out("Pfeffer nach Geschmack", 3)).toBe("Pfeffer nach Geschmack");
    expect(out("Für den Teig:", 2)).toBe("Für den Teig:");
  });

  it("Faktor 1 ändert die Zeile nicht", () => {
    expect(out("1,5 l Wasser", 1)).toBe("1,5 l Wasser");
    expect(out("1 Prise Muskat", 1)).toBe("1 Prise Muskat");
  });
});

describe("Mengen addieren und Einkaufsnamen", () => {
  it.each([
    ["200 g", "100 g", "300 g"],
    ["2", "1", "3"],
    ["1,5 EL", "1,5 EL", "3 EL"],
    ["2–3", "1", "3–4"],
    ["1 EL", "1 TL", null],
    ["200 g", "2", null],
    ["etwas", "1 g", null],
    ["", "1 g", null],
  ])("%s + %s = %s", (a, b, want) => {
    expect(addQuantities(a, b)).toBe(want);
  });

  it("Menge als Text und Name fürs Einkaufen", () => {
    expect(quantityText(p("200 g Mehl"))).toBe("200 g");
    expect(quantityText(p("Salz"))).toBeNull();
    expect(shoppingName(p("1 Zwiebel, fein gewürfelt"))).toBe("Zwiebel");
    expect(shoppingName(p("2 Dosen à 400 g Tomaten"))).toBe("400 g Tomaten");
    expect(shoppingName(p("1 Paprika (rot)"))).toBe("Paprika");
    expect(shoppingName(p("Pfeffer nach Geschmack"))).toBe("Pfeffer nach Geschmack");
  });
});
