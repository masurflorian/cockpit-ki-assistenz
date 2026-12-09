import { describe, expect, it } from "vitest";
import { checkResearchText, nameTokens } from "./research-privacy.js";

const blocked = (t: string, names: string[] = []) => checkResearchText(t, names).ok === false;

describe("checkResearchText: erlaubt", () => {
  it.each([
    "Geschenkideen für einen Gartenfreund bis 50 Euro",
    "Wie gehe ich damit um, wenn sich das Arbeitsamt nicht meldet",
    "Linsensuppe Rezept vegetarisch",
    "beste Akkuschrauber 2026 Test",
    "Kündigungsfrist Mietvertrag Gesetz Deutschland",
    "Waschmaschine Ersatzteil Pumpe Modell XY 500",
  ])("%s", (t) => {
    expect(checkResearchText(t)).toEqual({ ok: true });
  });
});

describe("checkResearchText: gesperrt", () => {
  it.each([
    ["Geburtstag am 12.03.1985", "Datum"],
    ["Termin 2026-11-30 beim Amt", "Datum"],
    ["geboren am 5. März 1990", "Datum"],
    ["Geschenk zum 24.12.", "Datum"],
    ["schreib an max.mustermann@example.com", "E-Mail"],
    ["Konto DE89 3704 0044 0532 0130 00", "IBAN"],
    ["ruf an unter +49 170 1234567", "Telefon"],
    ["Rufnummer 0170 1234567", "Telefon"],
    ["Kundennummer: A12345", "Kundennummer"],
    ["Kunden-Nr 99887", "Kundennummer"],
    ["Aktenzeichen 12 K 345/21", "Aktenzeichen"],
    ["Vertragsnummer 123456789012", "lange Nummer"],
    ["Wohnung in 20095 Hamburg", "PLZ"],
    ["wohnt in der Musterstraße 12", "Straße"],
    ["Hauptstr. 4a", "Straße"],
  ])("%s", (t) => {
    expect(blocked(t)).toBe(true);
  });

  it("nennt den Grund verständlich", () => {
    const r = checkResearchText("am 12.03.1985");
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.reason).toMatch(/Datum/);
  });
});

describe("checkResearchText: Namen aus dem Wissen", () => {
  const names = ["Erika Mustermann", "Lisa (Schwester)", "Familie", "Mama"];
  it("sperrt Vor- und Nachnamen als ganze Wörter, auch klein geschrieben", () => {
    expect(blocked("Geschenk für erika", names)).toBe(true);
    expect(blocked("Mustermann Adresse", names)).toBe(true);
    expect(blocked("Was schenke ich Lisa zum Einzug", names)).toBe(true);
  });
  it("ignoriert Rollenwörter und Wortteile", () => {
    expect(blocked("Geschenk für Mama", names)).toBe(false);
    expect(blocked("Familie Urlaub Ideen", names)).toBe(false);
    expect(blocked("Lisabon Reisetipps", names)).toBe(false);
  });
  it("nameTokens zerlegt sauber", () => {
    expect(nameTokens(["Erika Mustermann", "Lisa (Schwester)", "Mama"])).toEqual([
      "erika",
      "mustermann",
      "lisa",
    ]);
  });
});
