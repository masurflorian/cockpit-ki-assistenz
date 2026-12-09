/**
 * Schutz fürs Gedächtnis: Gesundheitsdaten und Zugangsdaten gehören nicht ins Wissen (im Zweifel ablehnen).
 * Eine Stichwortliste ist grob, aber sicher: Tom kann es selbst als Notiz anlegen, wenn er es will.
 */

const HEALTH = [
  "diagnose",
  "krankheit",
  "erkrankung",
  "medikament",
  "allergi",
  "blutdruck",
  "blutwert",
  "blutgruppe",
  "therapie",
  "depressi",
  "psychisch",
  "schwanger",
  "krebs",
  "diabet",
  "impfung",
  "impfpass",
  "operation",
  "arztbrief",
  "befund",
  "symptom",
  "schmerz",
  "gesundheit",
];

const SECRETS: RegExp[] = [
  // IBAN (auch mit Leerzeichen)
  /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/,
  // Passwort, PIN, TAN, PUK, Zugangscode … gefolgt von einem Wert
  /\b(passwort|kennwort|password|pin|tan|puk|zugangscode|zugangsnummer|sicherheitscode|cvv|cvc)\b\s*(ist|lautet|:|=)?\s*\S{3,}/i,
  // Kartennummer (13–19 Ziffern, auch gruppiert)
  /\b(?:\d[ -]?){13,19}\b/,
  // Steuer-ID, Sozialversicherungsnummer
  /\b(steuer-?id|steueridentifikationsnummer|sozialversicherungsnummer|rentenversicherungsnummer)\b/i,
];

export type MemoryVerdict = { ok: true } | { ok: false; reason: string };

export function checkMemory(parts: {
  title: string;
  topic: string;
  content: string;
}): MemoryVerdict {
  const text = `${parts.title}\n${parts.topic}\n${parts.content}`;
  const lower = text.toLocaleLowerCase("de");
  if (HEALTH.some((w) => lower.includes(w)))
    return {
      ok: false,
      reason:
        "Gesundheitsdaten merke ich mir nicht. Sag Tom das kurz; wenn er es will, kann er eine Notiz selbst anlegen.",
    };
  if (SECRETS.some((re) => re.test(text)))
    return {
      ok: false,
      reason:
        "Zugangsdaten, PINs, Passwörter, Kartennummern und IBAN merke ich mir nicht. Sag Tom das kurz.",
    };
  return { ok: true };
}
