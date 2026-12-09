import type { DocumentCategory } from "@cockpit/shared";

/**
 * Feste Art-Liste mit Kategorie. Das Modell wählt nur aus dieser Liste; Kategorie und Name ergeben sich
 * daraus im Code, damit gleiche Dokumente immer gleich benannt und einsortiert werden.
 */
export const DOCUMENT_TYPES = {
  Rechnung: "beleg",
  Beleg: "beleg",
  Mahnung: "beleg",
  Gutschrift: "beleg",
  Garantie: "beleg",
  Vertrag: "vertrag",
  Kündigung: "vertrag",
  Auftragsbestätigung: "vertrag",
  Police: "versicherung",
  Schadenmeldung: "versicherung",
  Bescheid: "amt",
  Antrag: "amt",
  Bescheinigung: "amt",
  Steuerbescheid: "steuer",
  Steuererklärung: "steuer",
  Kontoauszug: "bank",
  Arztbrief: "gesundheit",
  Befund: "gesundheit",
  Rezept: "gesundheit",
  Lohnabrechnung: "sonstiges",
  Zeugnis: "sonstiges",
  Bestätigung: "sonstiges",
  Brief: "sonstiges",
} as const satisfies Record<string, DocumentCategory>;

export type DocumentType = keyof typeof DOCUMENT_TYPES;
export const DOCUMENT_TYPE_LIST = Object.keys(DOCUMENT_TYPES) as DocumentType[];

export const isDocumentType = (v: string): v is DocumentType => Object.hasOwn(DOCUMENT_TYPES, v);

/** Übliche andere Bezeichnungen: „Lohnauswertung“ ist eine Lohnabrechnung usw. Reihenfolge = Vorrang. */
const ALIASES: [RegExp, DocumentType][] = [
  [
    /lohnauswertung|gehaltsabrechnung|entgeltabrechnung|verdienstabrechnung|lohnabrechnung|lohnzettel|gehaltsnachweis/i,
    "Lohnabrechnung",
  ],
  [/kontoauszug|kontoumsätze|umsatzübersicht/i, "Kontoauszug"],
  [/steuerbescheid/i, "Steuerbescheid"],
  [/steuererklärung/i, "Steuererklärung"],
  [/arztbrief/i, "Arztbrief"],
  [/befund/i, "Befund"],
  [/rezept/i, "Rezept"],
  [/versicherungsschein|police/i, "Police"],
  [/mahnung|zahlungserinnerung/i, "Mahnung"],
  [/gutschrift/i, "Gutschrift"],
  [/kündigung/i, "Kündigung"],
  [/rechnung/i, "Rechnung"],
  [/vertrag/i, "Vertrag"],
];

const aliasOf = (s: string): DocumentType | null => ALIASES.find(([re]) => re.test(s))?.[1] ?? null;

/**
 * Art bestimmen: genau aus der Liste, sonst über Synonyme („Lohnauswertung“), sonst am Titel
 * (Dateiname und Textanfang). Nichts davon erkannt: null.
 */
export function resolveArt(raw: string | null | undefined, titleText: string): DocumentType | null {
  const r = raw?.trim();
  if (r && isDocumentType(r)) return r;
  return (r ? aliasOf(r) : null) ?? aliasOf(titleText);
}

/** Ein Absender, der nur ein Dokumenttitel ist („Lohnauswertung“, „Rechnung“), ist keiner. */
export const looksLikeTitle = (sender: string): boolean =>
  sender.trim().split(/\s+/).length <= 2 && aliasOf(sender) !== null;

/** Rechtsformen und Füllwörter am Ende, damit „Stadtwerke Beispiel GmbH“ und „Stadtwerke Beispiel“ gleich heißen. */
const LEGAL =
  /\s*(?:[&+]\s*co\.?\s*)?\b(?:gmbh|mbh|ag|kg|ohg|se|ug|gbr|e\.?\s?v\.?|e\.?\s?k\.?|ltd\.?|inc\.?)(?=[\s,.]|$)/gi;

export function cleanSender(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(LEGAL, "")
    .replace(/[,;:.\s-]+$/g, "")
    .replace(/^[,;:.\s-]+/g, "")
    .trim()
    .slice(0, 60);
}

/** Schlüssel zum Vergleichen von Schreibweisen (ohne Groß/Klein, Leer- und Satzzeichen). */
export const senderKey = (s: string) =>
  cleanSender(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** Bereits verwendete Schreibweise desselben Absenders, sonst die gesäuberte neue. */
export function canonicalSender(raw: string, known: string[]): string {
  const clean = cleanSender(raw);
  const key = senderKey(clean);
  return key ? (known.find((k) => senderKey(k) === key) ?? clean) : clean;
}

/** Welche Bausteine im Namen einer Art stehen: Datum (Tag, nur Monat, keins), Absender, Person. */
export interface NamingRule {
  date: "tag" | "monat" | "aus";
  sender: boolean;
  person: boolean;
}

const R = (date: NamingRule["date"], sender: boolean, person: boolean): NamingRule => ({
  date,
  sender,
  person,
});

/** Standard je Art (in den Einstellungen änderbar). Die Person gehört zu persönlichen Dokumenten, nicht zum Haushalt. */
export const DEFAULT_NAMING: Record<DocumentType, NamingRule> = {
  Rechnung: R("tag", true, false),
  Beleg: R("tag", true, false),
  Mahnung: R("tag", true, false),
  Gutschrift: R("tag", true, false),
  Garantie: R("tag", true, false),
  Vertrag: R("tag", true, false),
  Kündigung: R("tag", true, false),
  Auftragsbestätigung: R("tag", true, false),
  Police: R("tag", true, false),
  Schadenmeldung: R("tag", true, false),
  Bescheid: R("tag", true, true),
  Antrag: R("tag", true, true),
  Bescheinigung: R("tag", true, true),
  Steuerbescheid: R("tag", true, true),
  Steuererklärung: R("tag", true, true),
  Kontoauszug: R("monat", true, true),
  Arztbrief: R("tag", true, true),
  Befund: R("tag", true, true),
  Rezept: R("tag", true, true),
  Lohnabrechnung: R("monat", true, true),
  Zeugnis: R("tag", true, false),
  Bestätigung: R("tag", true, false),
  Brief: R("tag", true, false),
};

export type NamingRules = Record<string, NamingRule>;

/** Gespeicherte Abweichungen über den Standard legen (unbekannte Arten werden ignoriert). */
export function resolveNaming(stored: Partial<NamingRules> | undefined): NamingRules {
  const out: NamingRules = { ...DEFAULT_NAMING };
  for (const [art, rule] of Object.entries(stored ?? {}))
    if (rule && isDocumentType(art)) out[art] = rule;
  return out;
}

/** „Nachname, Vorname“ → „Vorname Nachname“, Anreden weg, einheitliche Großschreibung. */
export function cleanPerson(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:herr|frau|hr\.|fr\.|dr\.|prof\.)\s+/i, "");
  const comma = s.match(/^([^,]+),\s*(.+)$/);
  if (comma?.[1] && comma[2]) s = `${comma[2]} ${comma[1]}`;
  return s
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase("de") + w.slice(1).toLocaleLowerCase("de"))
    .join(" ")
    .slice(0, 60);
}

/** Bereits verwendete Schreibweise derselben Person, sonst die gesäuberte neue. */
export function canonicalPerson(raw: string, known: string[]): string {
  const clean = cleanPerson(raw);
  const key = clean.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return key
    ? (known.find((k) => k.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") === key) ?? clean)
    : clean;
}

/** „JJJJ-MM-TT Art Absender“ (oder JJJJ-MM): fehlende Teile fallen weg, Name nie leer. */
export function buildDocumentName(p: {
  date?: string | null;
  art?: string | null;
  sender?: string | null;
  person?: string | null;
}): string {
  const name = [p.date, p.art, p.sender].filter((x): x is string => Boolean(x)).join(" ");
  const full = p.person ? `${name || "Dokument"} – ${p.person}` : name || "Dokument";
  return full.slice(0, 160);
}

const MONTHS = [
  "januar",
  "februar",
  "märz",
  "april",
  "mai",
  "juni",
  "juli",
  "august",
  "september",
  "oktober",
  "november",
  "dezember",
];

/** Steht das Datum (JJJJ-MM-TT oder JJJJ-MM) in einer der üblichen Schreibweisen im Text? */
export function dateInText(date: string, text: string): boolean {
  const m = date.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m?.[1] || !m[2]) return false;
  const [y, mo, d] = [m[1], m[2], m[3]];
  const t = text.toLowerCase().replace(/\s+/g, " ");
  const monthName = MONTHS[Number(mo) - 1];
  if (!monthName) return false;
  const candidates: string[] = [`${y}-${mo}`];
  if (d) {
    const dd = String(Number(d));
    const mm = String(Number(mo));
    candidates.push(
      `${d}.${mo}.${y}`,
      `${dd}.${mm}.${y}`,
      `${d}.${mo}.${y.slice(2)}`,
      `${dd}.${mm}.${y.slice(2)}`,
      `${dd}. ${monthName} ${y}`,
      `${d}-${mo}-${y}`,
    );
  } else {
    candidates.push(`${mo}/${y}`, `${Number(mo)}/${y}`, `${monthName} ${y}`, `${mo}.${y}`);
  }
  return candidates.some((c) => t.includes(c));
}
