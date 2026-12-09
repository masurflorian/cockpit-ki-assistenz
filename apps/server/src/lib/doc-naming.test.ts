import { describe, expect, it } from "vitest";
import { createNamingModel } from "../chat/model.js";
import {
  buildDocumentName,
  canonicalSender,
  cleanPerson,
  cleanSender,
  DEFAULT_NAMING,
  DOCUMENT_TYPES,
  dateInText,
  looksLikeTitle,
  resolveArt,
  resolveNaming,
} from "./doc-naming.js";
import { buildSuggestion, cloudSuggester, maskForCloud } from "./doc-suggest.js";

describe("Absender vereinheitlichen", () => {
  it("entfernt Rechtsformen und Satzzeichen", () => {
    expect(cleanSender("Stadtwerke Beispiel GmbH")).toBe("Stadtwerke Beispiel");
    expect(cleanSender("Beispiel Mobilfunk GmbH & Co. KG")).toBe("Beispiel Mobilfunk");
    expect(cleanSender("Verein Muster e.V.")).toBe("Verein Muster");
    expect(cleanSender("  Finanzamt   Musterstadt, ")).toBe("Finanzamt Musterstadt");
    expect(cleanSender("Bagger AG")).toBe("Bagger");
    expect(cleanSender("Agrar Handel")).toBe("Agrar Handel"); // „ag“ nur als ganzes Wort
  });
  it("übernimmt eine schon verwendete Schreibweise", () => {
    const known = ["Stadtwerke Beispiel"];
    expect(canonicalSender("STADTWERKE BEISPIEL GMBH", known)).toBe("Stadtwerke Beispiel");
    expect(canonicalSender("stadtwerke-beispiel", known)).toBe("Stadtwerke Beispiel");
    expect(canonicalSender("Andere Firma", known)).toBe("Andere Firma");
  });
});

describe("Name nach festem Schema", () => {
  it("Datum Art Absender, fehlende Teile fallen weg", () => {
    expect(
      buildDocumentName({ date: "2026-03-14", art: "Rechnung", sender: "Stadtwerke Beispiel" }),
    ).toBe("2026-03-14 Rechnung Stadtwerke Beispiel");
    expect(buildDocumentName({ date: "2026-03", art: "Kontoauszug", sender: null })).toBe(
      "2026-03 Kontoauszug",
    );
    expect(buildDocumentName({})).toBe("Dokument");
  });
});

describe("Datum im Text finden", () => {
  it("erkennt übliche Schreibweisen", () => {
    expect(dateInText("2026-03-14", "Datum: 14.03.2026")).toBe(true);
    expect(dateInText("2026-03-04", "am 4.3.2026 geschrieben")).toBe(true);
    expect(dateInText("2026-05-12", "Berlin, 12. Mai 2026")).toBe(true);
    expect(dateInText("2026-03", "Rechnungsmonat März 2026")).toBe(true);
    expect(dateInText("2026-03", "Zeitraum 03/2026")).toBe(true);
    expect(dateInText("2026-03-14", "Datum: 15.03.2026")).toBe(false);
    expect(dateInText("quatsch", "x")).toBe(false);
  });
});

describe("Vorschlag prüfen", () => {
  const pages = ["Stadtwerke Beispiel GmbH\nRechnung Nr. 123\nDatum: 14.03.2026"];
  it("baut Name und Kategorie aus bestätigten Angaben", () => {
    const s = buildSuggestion(
      { art: "Rechnung", absender: "Stadtwerke Beispiel GmbH", datum: "2026-03-14" },
      pages,
    );
    expect(s).toMatchObject({
      name: "2026-03-14 Rechnung Stadtwerke Beispiel",
      category: "beleg",
      missing: [],
    });
  });
  it("lässt Erfundenes weg: Absender nicht im Text, Datum nicht im Text, Art nicht aus der Liste", () => {
    const s = buildSuggestion(
      { art: "Liebesbrief", absender: "Phantasie AG", datum: "2026-04-01" },
      ["Irgendein Text ohne Art und ohne Absender"],
    );
    expect(s.name).toBe("Dokument");
    expect(s.category).toBe("sonstiges");
    expect(s.missing).toEqual(["art", "sender", "date"]);
  });
  it("gleicher Absender in anderer Schreibweise bekommt die bekannte", () => {
    const s = buildSuggestion(
      { art: "Rechnung", absender: "Stadtwerke Beispiel", datum: "" },
      pages,
      { knownSenders: ["Stadtwerke  Beispiel"] },
    );
    expect(s.sender).toBe("Stadtwerke  Beispiel");
    expect(s.name).toBe("Rechnung Stadtwerke  Beispiel");
  });
  it("Kategorie folgt der Art, auch für sensible", () => {
    expect(DOCUMENT_TYPES.Arztbrief).toBe("gesundheit");
    expect(DOCUMENT_TYPES.Kontoauszug).toBe("bank");
  });
  it("unplausibles Jahr wird nicht übernommen", () => {
    const old = ["Beispiel\n01.01.1850"];
    expect(
      buildSuggestion({ art: "Brief", absender: "Beispiel", datum: "1850-01-01" }, old).date,
    ).toBeNull();
  });
});

describe("Cloud-Benennung", () => {
  it("schwärzt IBAN und lange Zahlen, lässt Datum und kurze Nummern stehen (ab 8 Ziffern wird geschwärzt), kürzt auf den Anfang", () => {
    const text = [
      "Stadtwerke Beispiel GmbH\nRechnung Nr. 4711 vom 14.03.2026",
      "IBAN DE89 3704 0044 0532 0130 00, Steuer-ID 12345678901, Konto 1234567890",
      "Sozialversicherungsnummer 12 150685 M 123",
    ].join("\n");
    const out = maskForCloud([text]);
    expect(out).toContain("14.03.2026");
    expect(out).toContain("Nr. 4711");
    expect(out).not.toMatch(/DE89|0532|12345678901|1234567890|150685/);
    expect(out).toContain("[IBAN]");
    expect(maskForCloud(["x".repeat(10_000)]).length).toBeLessThanOrEqual(3000);
  });

  it("gibt dem Modell nur den geschwärzten Anfang und baut den Namen im Code", async () => {
    let seen = "";
    const s = cloudSuggester(async (_system, user) => {
      seen = user;
      return {
        art: "Lohnabrechnung",
        absender: "Beispiel Handel GmbH",
        datum: "2026-10-31",
        person: "Max Mustermann",
      };
    });
    const pages = [
      "Beispiel Handel GmbH\nLohnabrechnung Oktober\nDatum 31.10.2026\nIBAN DE89 3704 0044 0532 0130 00",
    ];
    const r = await s.suggest(pages, "scan.pdf");
    expect(seen).not.toContain("0532");
    expect(r).toMatchObject({
      name: "2026-10 Lohnabrechnung Beispiel Handel",
      category: "sonstiges",
      missing: ["person"],
    });
    // zu wenig Text: kein Aufruf, kein Vorschlag
    expect(await s.suggest(["kurz"], "x.pdf")).toBeNull();
  });

  it("Modell ist nur mit Schlüssel und Anbieterliste vorhanden", () => {
    const base = {
      openrouterApiKey: "k",
      namingModel: "mistralai/mistral-small-2603",
      namingProviders: ["mistral"],
    };
    expect(createNamingModel(base)).not.toBeNull();
    expect(createNamingModel({ ...base, openrouterApiKey: undefined })).toBeNull();
    expect(createNamingModel({ ...base, namingProviders: [] })).toBeNull();
  });
});

describe("Lohnabrechnung: Monat, Firma, Person", () => {
  const pages = [
    "Beispiel Handel GmbH\nLohn/Gehaltsabrechnung\nAbrechnungsmonat: Oktober 2026\nMuster, Tom\nPersonalnummer 4711",
  ];
  it("Name: Monat, Art, Firma – Person", () => {
    const s = buildSuggestion(
      {
        art: "Lohnabrechnung",
        absender: "Beispiel Handel GmbH",
        datum: "2026-10-31",
        person: "Muster, Tom",
      },
      pages,
    );
    expect(s).toMatchObject({
      name: "2026-10 Lohnabrechnung Beispiel Handel – Tom Muster",
      category: "sonstiges",
      missing: [],
    });
  });
  it("Person in jeder Schreibweise gleich, bekannte Schreibweise gewinnt", () => {
    expect(cleanPerson("Herr MUSTER, TOM")).toBe("Tom Muster");
    expect(cleanPerson("tom muster")).toBe("Tom Muster");
    const s = buildSuggestion(
      {
        art: "Lohnabrechnung",
        absender: "Beispiel Handel",
        datum: "2026-10",
        person: "Tom Muster",
      },
      pages,
      { knownPeople: ["Tom Muster"] },
    );
    expect(s.person).toBe("Tom Muster");
  });
  it("Person nur, wenn jedes Wort im Text steht; sonst fehlt sie (nie geraten)", () => {
    const s = buildSuggestion(
      {
        art: "Lohnabrechnung",
        absender: "Beispiel Handel",
        datum: "2026-10",
        person: "Max Mustermann",
      },
      pages,
    );
    expect(s.person).toBeNull();
    expect(s.missing).toContain("person");
    expect(s.name).toBe("2026-10 Lohnabrechnung Beispiel Handel");
  });
  it("Andere Arten bekommen keine Person und behalten den Tag", () => {
    const s = buildSuggestion(
      {
        art: "Rechnung",
        absender: "Beispiel Handel",
        datum: "2026-10-31",
        person: "Tom Muster",
      },
      ["Beispiel Handel\nRechnung vom 31.10.2026\nTom Muster"],
    );
    expect(s.name).toBe("2026-10-31 Rechnung Beispiel Handel");
    expect(s.person).toBeNull();
  });
});

describe("Regeln je Art einstellbar", () => {
  const pages = ["Stadtwerke Beispiel GmbH\nRechnung\n14.03.2026\nTom Muster"];
  const answer = {
    art: "Rechnung",
    absender: "Stadtwerke Beispiel",
    datum: "2026-03-14",
    person: "Tom Muster",
  };
  const withRule = (r: { date: "tag" | "monat" | "aus"; sender: boolean; person: boolean }) => ({
    rules: { ...resolveNaming(undefined), Rechnung: r },
  });
  it("Standard: Rechnung mit Tag und Absender, ohne Person", () => {
    expect(buildSuggestion(answer, pages).name).toBe("2026-03-14 Rechnung Stadtwerke Beispiel");
  });
  it("mit Person, nur Monat, ohne Absender oder ganz ohne Datum, je nach Regel", () => {
    expect(
      buildSuggestion(answer, pages, withRule({ date: "tag", sender: true, person: true })).name,
    ).toBe("2026-03-14 Rechnung Stadtwerke Beispiel – Tom Muster");
    expect(
      buildSuggestion(answer, pages, withRule({ date: "monat", sender: true, person: false })).name,
    ).toBe("2026-03 Rechnung Stadtwerke Beispiel");
    expect(
      buildSuggestion(answer, pages, withRule({ date: "aus", sender: false, person: false })).name,
    ).toBe("Rechnung");
  });
  it("abgewählte Bausteine gelten nicht als „fehlt“", () => {
    const s = buildSuggestion(
      { ...answer, absender: "", datum: "" },
      pages,
      withRule({ date: "aus", sender: false, person: false }),
    );
    expect(s.missing).toEqual([]);
  });
  it("resolveNaming: Abweichung gewinnt, unbekannte Art wird ignoriert", () => {
    const r = resolveNaming({
      Rechnung: { date: "monat", sender: false, person: true },
      Quatsch: { date: "tag", sender: true, person: true },
    });
    expect(r.Rechnung).toEqual({ date: "monat", sender: false, person: true });
    expect(r.Quatsch).toBeUndefined();
    expect(r.Vertrag).toEqual(DEFAULT_NAMING.Vertrag);
  });
});

describe("Fall „Lohnauswertung“", () => {
  const pages = [
    "Lohnauswertung\nBeispiel Handel GmbH\nAbrechnungsmonat Oktober 2026\nMuster, Tom\nBrutto 3.000,00",
  ];
  it("Synonyme und Titel ergeben die Art", () => {
    expect(resolveArt("Lohnabrechnung", "")).toBe("Lohnabrechnung");
    expect(resolveArt("Lohnauswertung", "")).toBe("Lohnabrechnung");
    expect(resolveArt("Gehaltsabrechnung", "")).toBe("Lohnabrechnung");
    expect(resolveArt("", "Lohnauswertungen_Oktober_2026.pdf")).toBe("Lohnabrechnung");
    expect(resolveArt("Quatsch", "nichts Passendes")).toBeNull();
  });
  it("ein Dokumenttitel ist kein Absender", () => {
    expect(looksLikeTitle("Lohnauswertung")).toBe(true);
    expect(looksLikeTitle("Rechnung")).toBe(true);
    expect(looksLikeTitle("Rechnungswesen Müller GmbH Berlin")).toBe(false);
    expect(looksLikeTitle("Stadtwerke Beispiel")).toBe(false);
  });
  it("Modell liefert Titel als Art und Absender: der Name wird trotzdem richtig", () => {
    const s = buildSuggestion(
      {
        art: "Lohnauswertung",
        absender: "Lohnauswertung",
        datum: "2026-10-31",
        person: "Tom Muster",
      },
      pages,
      { fileName: "Lohnauswertungen_Oktober_2026_muster.pdf" },
    );
    // Absender war nur der Titel: fehlt, wird nicht geraten
    expect(s.art).toBe("Lohnabrechnung");
    expect(s.sender).toBeNull();
    expect(s.date).toBe("2026-10");
    expect(s.person).toBe("Tom Muster");
    expect(s.name).toBe("2026-10 Lohnabrechnung – Tom Muster");
    expect(s.missing).toEqual(["sender"]);
    expect(s.raw?.art).toBe("Lohnauswertung");
  });
  it("richtige Antwort: Monat, Art, Firma – Person", () => {
    const s = buildSuggestion(
      {
        art: "Lohnabrechnung",
        absender: "Beispiel Handel",
        datum: "2026-10",
        person: "Muster, Tom",
      },
      pages,
      { fileName: "x.pdf" },
    );
    expect(s.name).toBe("2026-10 Lohnabrechnung Beispiel Handel – Tom Muster");
  });
});

describe("Eigene Absender-Namen", () => {
  const pages = [
    "Jörg Beispiel*Musterweg 1*01234 Beispielstadt\nLohnabrechnung\nOktober 2026\nMuster, Tom",
  ];
  const answer = {
    art: "Lohnabrechnung",
    absender: "Jörg Beispiel",
    datum: "2026-10",
    person: "Tom Muster",
  };
  it("Zuordnung ersetzt den erkannten Namen im Dokumentnamen", () => {
    const s = buildSuggestion(answer, pages, {
      senderAliases: { "jörg beispiel": "fotostudio24" },
    });
    expect(s.name).toBe("2026-10 Lohnabrechnung fotostudio24 – Tom Muster");
    expect(s.sender).toBe("fotostudio24");
  });
  it("ohne Zuordnung bleibt der erkannte Name; ein nicht im Text stehender Absender wird auch mit Zuordnung nie übernommen", () => {
    expect(buildSuggestion(answer, pages).name).toBe(
      "2026-10 Lohnabrechnung Jörg Beispiel – Tom Muster",
    );
    const bank = buildSuggestion({ ...answer, absender: "Sparkasse Beispielstadt" }, pages, {
      senderAliases: { "sparkasse beispielstadt": "Bank" },
    });
    expect(bank.sender).toBeNull();
    expect(bank.missing).toContain("sender");
  });
});

describe("Mein Name: vertauschte Angaben zurücktauschen", () => {
  const pages = [
    "Jörg Beispiel*Musterweg 1*01234 Beispielstadt\nLohnabrechnung\nOktober 2026\nMuster, Tom",
  ];
  const swapped = {
    art: "Lohnabrechnung",
    absender: "Tom Muster",
    datum: "2026-10",
    person: "Jörg Beispiel",
  };
  it("tauscht zurück, wenn der Absender mein Name ist", () => {
    const s = buildSuggestion(swapped, pages, { ownName: "Tom Muster" });
    expect(s.sender).toBe("Jörg Beispiel");
    expect(s.person).toBe("Tom Muster");
    expect(s.name).toBe("2026-10 Lohnabrechnung Jörg Beispiel – Tom Muster");
  });
  it("richtige Angaben bleiben, ohne „Mein Name“ wird nichts getauscht", () => {
    const ok = { ...swapped, absender: "Jörg Beispiel", person: "Tom Muster" };
    expect(buildSuggestion(ok, pages, { ownName: "Tom Muster" }).name).toBe(
      "2026-10 Lohnabrechnung Jörg Beispiel – Tom Muster",
    );
    // ohne „Mein Name“ bleibt die Angabe des Modells, wie sie ist
    const plain = buildSuggestion(swapped, pages);
    expect(plain.person).toBe("Jörg Beispiel");
  });
  it("Schreibweise von „Mein Name“ egal (Nachname, Vorname, Groß/Klein)", () => {
    const s = buildSuggestion(swapped, pages, { ownName: "MUSTER, tom" });
    expect(s.sender).toBe("Jörg Beispiel");
  });
});
