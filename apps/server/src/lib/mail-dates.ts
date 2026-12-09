import { addDays, type IsoDate } from "./time.js";

/**
 * Datumsprüfung für Vorschläge aus Mails: Das Modell zitiert nur die Textstelle, umgerechnet wird hier.
 * Was nicht eindeutig ist, ergibt null (dann wird der Vorschlag ohne Datum angeboten).
 */

const MONTHS: Record<string, number> = {
  jan: 1,
  januar: 1,
  jänner: 1,
  feb: 2,
  februar: 2,
  mär: 3,
  märz: 3,
  maerz: 3,
  apr: 4,
  april: 4,
  mai: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dez: 12,
  dezember: 12,
};
const WEEKDAYS: Record<string, number> = {
  sonntag: 0,
  montag: 1,
  dienstag: 2,
  mittwoch: 3,
  donnerstag: 4,
  freitag: 5,
  samstag: 6,
  sonnabend: 6,
};

/** Für den Vergleich: klein, Leerraum zusammengefasst, Anführungszeichen und Striche vereinheitlicht */
export function normalizeQuote(s: string): string {
  return s
    .toLowerCase()
    .replace(/[„“”«»"]/g, '"')
    .replace(/[‚‘’']/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** Steht das Zitat wörtlich im Text, den das Modell gesehen hat? */
export function quoteFound(quote: string, source: string): boolean {
  const q = normalizeQuote(quote);
  return q.length >= 3 && normalizeQuote(source).includes(q);
}

const pad = (n: number) => String(n).padStart(2, "0");

function makeDate(y: number, m: number, d: number): IsoDate | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // z. B. 31.02.
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Ohne Jahr: dieses Jahr, liegt es vor dem Bezugsdatum, nächstes Jahr */
function withoutYear(ref: IsoDate, m: number, d: number): IsoDate | null {
  const y = Number(ref.slice(0, 4));
  const date = makeDate(y, m, d);
  if (!date) return null;
  return date < ref ? makeDate(y + 1, m, d) : date;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** Alle Daten in einer Textstelle (null = erkannt, aber ungültig) */
function datesIn(quote: string, ref: IsoDate): (IsoDate | null)[] {
  let rest = normalizeQuote(quote);
  const out: (IsoDate | null)[] = [];
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => IsoDate | null | undefined) => {
    for (const m of rest.matchAll(re)) {
      const d = fn(m);
      if (d !== undefined) out.push(d);
    }
    rest = rest.replace(re, (all, ...g) =>
      fn([all, ...g] as unknown as RegExpMatchArray) === undefined ? all : " ",
    );
  };
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => makeDate(Number(m[1]), Number(m[2]), Number(m[3])));
  take(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})\b/g, (m) =>
    makeDate(fullYear(m[3] ?? ""), Number(m[2]), Number(m[1])),
  );
  take(/\b(\d{1,2})\.\s?(\d{1,2})\.(?!\d)/g, (m) => withoutYear(ref, Number(m[2]), Number(m[1])));
  take(/\b(\d{1,2})\.?\s+([a-zäö]{3,9})\.?(?:\s+(\d{4}))?\b/g, (m) => {
    const month = MONTHS[m[2] ?? ""];
    if (!month) return undefined; // „14 Uhr“, „3 Tage“: kein Datum
    return m[3]
      ? makeDate(Number(m[3]), month, Number(m[1]))
      : withoutYear(ref, month, Number(m[1]));
  });
  for (const [word, days] of [
    ["übermorgen", 2],
    ["morgen", 1],
    ["heute", 0],
  ] as const) {
    const re = new RegExp(`(^|[^a-zäöüß])${word}(?![a-zäöüß])`, "g");
    if (re.test(rest)) {
      out.push(addDays(ref, days));
      rest = rest.replace(re, "$1 ");
    }
  }
  // Wochentag: neben einem Datum nur als Probe (muss passen), allein der nächste solche Tag nach der Mail
  const named = Object.entries(WEEKDAYS)
    .filter(([name]) => new RegExp(`(^|[^a-zäöüß])${name}s?(?![a-zäöüß])`).test(rest))
    .map(([, wd]) => wd);
  if (named.length > 1) return [null];
  const wd = named[0];
  if (wd === undefined) return out;
  if (out.length > 0)
    return out.map((d) => (d && new Date(`${d}T12:00:00Z`).getUTCDay() === wd ? d : null));
  const refWd = new Date(`${ref}T12:00:00Z`).getUTCDay();
  return [addDays(ref, (wd - refWd + 7) % 7 || 7)];
}

/**
 * Datum aus der zitierten Textstelle, Bezugsdatum = Datum der Mail (Europe/Berlin). Mehrere verschiedene
 * Daten, ungültige Daten oder Daten vor der Mail ergeben null.
 */
export function resolveDate(quote: string, ref: IsoDate): IsoDate | null {
  const found = datesIn(quote, ref);
  if (found.length === 0 || found.some((d) => d === null)) return null;
  const unique = [...new Set(found)];
  if (unique.length !== 1) return null;
  const date = unique[0] as IsoDate;
  if (date < ref || date > addDays(ref, 730)) return null;
  return date;
}

/** Uhrzeit aus der Textstelle („14 Uhr“, „14:30“, „14.30 Uhr“); mehrere verschiedene ergeben null */
export function resolveTime(quote: string): string | null {
  const q = normalizeQuote(quote);
  // Zeitraum („14 bis 16 Uhr“, „14-16 Uhr“): Beginn zählt
  const range = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|bis)\s*\d{1,2}(?:[:.]\d{2})?\s*uhr\b/.exec(q);
  if (range) {
    const h = Number(range[1]);
    const min = Number(range[2] ?? 0);
    return h > 23 || min > 59 ? null : `${pad(h)}:${pad(min)}`;
  }
  const found = new Set<string>();
  for (const m of q.matchAll(
    /\b(\d{1,2})[:.](\d{2})\s*uhr\b|\b(\d{1,2}):(\d{2})\b|\b(\d{1,2})\s*uhr\b/g,
  )) {
    const h = Number(m[1] ?? m[3] ?? m[5]);
    const min = Number(m[2] ?? m[4] ?? 0);
    if (h > 23 || min > 59) return null;
    found.add(`${pad(h)}:${pad(min)}`);
  }
  return found.size === 1 ? ([...found][0] as string) : null;
}
