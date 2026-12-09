import { describe, expect, it } from "vitest";
import { isGarbageText } from "./pdf-text.js";

const GARBAGE = `¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¦§¨¥¥¥¥©§©ª«
012
¥¥  ¥3¥4¥¥¥
!"#$%&'(!)* +,!-".%-,/0-1&4%>-#! 13)4!+-!)1#$2""3#$ 4!3+-!%56789!&)  4!3+-!%56/-&)
§§§§ª¥ªª§¨§§¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¨§
0@'(,// !  1!%$>$>%""  116¤ *A0 B*A0 =/)0@'D5) ;$<)6D%5 =!&%,+6D%5 1!%$>9)6D5) 49&?)6D%5
º©ªª§¨§§»§¹§¥¼½¾¿¿ÀÁÂ¾¯´¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¥¹§©¥­Ã§§¥¹¥¨§`;

const GOOD = `Beispiel Handel GmbH, Musterstraße 1, 12345 Musterstadt
Lohn/Gehaltsabrechnung für Oktober 2026
Personalnummer 00002   Steuerklasse 1   Krankenkasse Beispielkasse
Gesamtbrutto 3.000,00 EUR   Lohnsteuer 400,00 EUR   Sozialversicherung 600,00 EUR
Auszahlungsbetrag 2.000,00 EUR wird auf das angegebene Konto überwiesen. Vielen Dank.`;

describe("Brauchbare Textebene?", () => {
  it("erkennt Zeichensalat aus falsch eingebetteten Schriften", () => {
    expect(isGarbageText(GARBAGE)).toBe(true);
  });
  it("lässt echten Text stehen, auch mit vielen Zahlen", () => {
    expect(isGarbageText(GOOD)).toBe(false);
  });
  it("zu wenig Text gilt als unbrauchbar (dann OCR)", () => {
    expect(isGarbageText("  kurz  ")).toBe(true);
    expect(isGarbageText("")).toBe(true);
  });
});
