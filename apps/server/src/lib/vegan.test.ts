import { describe, expect, it } from "vitest";
import { veganHints } from "./vegan.js";

// Nur erfundene Zeilen
describe("Vegan-Hinweis", () => {
  it.each([
    "250 g Reis",
    "300 g Weizenmehl",
    "1 Eisbergsalat",
    "200 ml Hafermilch",
    "400 ml Kokosmilch",
    "2 EL Erdnussbutter",
    "50 g vegane Butter",
    "100 g Sojajoghurt",
    "1 Dose gehackte Tomaten",
    "2 EL gehackte Walnüsse",
    "1 TL Ei-Ersatz",
    "Margarine",
    "3 Zwiebeln",
    "Salz",
  ])("%s ist unauffällig", (line) => {
    expect(veganHints([line])).toEqual([]);
  });

  it.each([
    ["2 Eier", "Eier"],
    ["1 Ei", "Ei"],
    ["3 Eigelb", "Eigelb"],
    ["100 g Speck", "Speck"],
    ["2 EL Fischsauce", "Fischsauce"],
    ["500 ml Brühe (Rind)", "Rind"],
    ["250 g Milchreis", "Milchreis"],
    ["200 g Hackfleisch", "Hackfleisch"],
    ["200 g Frischkäse", "Frischkäse"],
    ["1 EL Honig", "Honig"],
    ["2 Blatt Gelatine", "Gelatine"],
    ["100 ml Sahne", "Sahne"],
  ])("%s schlägt an", (line, word) => {
    expect(veganHints([line])).toContain(word);
  });

  it("sammelt mehrere Treffer ohne Doppelte", () => {
    expect(veganHints(["2 Eier", "1 Ei", "100 g Butter", "50 ml Milch", "3 Eier"])).toEqual([
      "Eier",
      "Ei",
      "Butter",
      "Milch",
    ]);
  });
});
