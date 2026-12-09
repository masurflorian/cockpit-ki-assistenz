import type { Db } from "../db/index.js";
import { getSetting } from "../settings.js";
import type { KnowledgeService } from "./knowledge.js";

/**
 * Datenschutz-Prüfung für alles, was an eine Suchmaschine oder fremde Seite geht. Persönliche Themen sind erlaubt,
 * personenbezogene Daten nie: keine Namen, Daten, Adressen, Nummern. Die Erkennung ist bewusst grob; im Zweifel
 * lehnt sie ab und die Assistentin soll den Auftrag umformulieren.
 */

const MONTHS =
  "januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember";

const PATTERNS: { reason: string; test: RegExp }[] = [
  {
    reason: "ein Datum",
    test: new RegExp(
      `\\b\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\s?\\d{2,4})?(?!\\d)|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}\\.?\\s*(?:${MONTHS})\\s+\\d{4}\\b`,
      "i",
    ),
  },
  { reason: "eine E-Mail-Adresse", test: /[^\s@]+@[^\s@]+\.[^\s@]+/ },
  { reason: "eine IBAN", test: /\b[A-Z]{2}\d{2}\s?(?:[A-Z0-9]{4}\s?){2,7}[A-Z0-9]{1,4}\b/ },
  { reason: "eine Telefonnummer", test: /(?:\+|\b00)\d[\d\s()/-]{7,}\d|\b0\d{2,5}[\s/-]\d{4,}/ },
  {
    reason: "eine lange Nummer (Konto, Kunde, Vertrag)",
    test: /\d(?:[\s./-]?\d){8,}/,
  },
  {
    reason: "eine Postleitzahl mit Ort",
    test: /\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+/,
  },
  {
    reason: "eine Straße mit Hausnummer",
    test: /[A-ZÄÖÜa-zäöüß.-]*(?:straße|strasse|str\.|weg|allee|platz|gasse|ring|damm|ufer)\s+\d+[a-z]?\b/i,
  },
  {
    reason: "eine Kunden-, Vertrags- oder Aktenzeichen-Nummer",
    test: /\b(?:kunden|vertrags|versicherungs|policen|mitglieds|rechnungs|bestell|steuer|sozialversicherungs)[-\s]?(?:nr|nummer|no)\b\.?\s*[:#]?\s*[A-Z0-9]|\baktenzeichen\b\s*[:#]?\s*[A-Z0-9]/i,
  },
];

/** Wörter in Personen-Notizen, die keine Namen sind */
const NOT_NAMES = new Set([
  "familie",
  "freunde",
  "freund",
  "freundin",
  "kollegen",
  "personen",
  "geburtstage",
  "geburtstag",
  "mama",
  "papa",
  "mutti",
  "vati",
  "oma",
  "opa",
  "eltern",
  "geschwister",
  "bruder",
  "schwester",
  "kinder",
  "kind",
  "sohn",
  "tochter",
  "cousin",
  "cousine",
  "onkel",
  "tante",
  "nachbarn",
  "und",
  "von",
  "van",
  "der",
  "die",
  "das",
]);

export function nameTokens(fullNames: string[]): string[] {
  const out = new Set<string>();
  for (const full of fullNames) {
    const clean = full.replace(/\([^)]*\)/g, " ");
    for (const t of clean.split(/[\s,;/&+-]+/)) {
      const token = t.trim().toLocaleLowerCase("de");
      if (token.length >= 3 && !NOT_NAMES.has(token) && /^\p{L}+$/u.test(token)) out.add(token);
    }
  }
  return [...out];
}

export type PrivacyCheck = { ok: true } | { ok: false; reason: string };

/**
 * Prüft einen Suchauftrag oder eine Suchanfrage. `names` sind Namen aus dem eigenen Wissen (siehe
 * `researchNames`); sie werden als ganze Wörter gesucht, ohne Rücksicht auf Groß-/Kleinschreibung.
 */
export function checkResearchText(text: string, names: string[] = []): PrivacyCheck {
  for (const p of PATTERNS) {
    if (p.test.test(text)) {
      return {
        ok: false,
        reason: `Der Text enthält ${p.reason}. Ohne persönliche Angaben formulieren, nur das Thema suchen.`,
      };
    }
  }
  const lower = text.toLocaleLowerCase("de");
  for (const token of nameTokens(names)) {
    const re = new RegExp(
      `(?<![\\p{L}\\d])${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`,
      "u",
    );
    if (re.test(lower)) {
      return {
        ok: false,
        reason:
          "Der Text enthält einen Namen aus deinem Wissen oder deinen Einstellungen. Namen gehen nie ins Internet; das Thema ohne Namen formulieren.",
      };
    }
  }
  return { ok: true };
}

/** Namen, die nie in eine Suche dürfen: Titel von Personen-/Familien-Notizen und „Mein Name“. */
export function researchNames(deps: {
  db: Db;
  knowledge: Pick<KnowledgeService, "list">;
}): string[] {
  const own = getSetting(deps.db, "documents").ownName;
  const notes = deps.knowledge
    .list()
    .filter((n) => /person|famili|freund|kontakt/i.test(n.topic))
    .map((n) => n.title);
  return [...(own ? [own] : []), ...notes];
}
