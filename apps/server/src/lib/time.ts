/** Datumslogik immer in einer festen Zeitzone (Standard Europe/Berlin), Daten als "YYYY-MM-DD". */

export type IsoDate = string;

export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  // en-CA formatiert als YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parts(date: IsoDate): [number, number, number] {
  return date.split("-").map(Number) as [number, number, number];
}

function format(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = parts(date);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return format(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Monate addieren; der Tag wird auf das Monatsende gekappt (31.01. + 1 Monat = 28./29.02.). */
export function addMonths(date: IsoDate, months: number, anchorDay?: number): IsoDate {
  const [y, m, d] = parts(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return format(ny, nm, Math.min(anchorDay ?? d, daysInMonth(ny, nm)));
}

export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

export interface Recurrence {
  freq: Frequency;
  interval: number;
  /** Ursprünglicher Monatstag, damit 31. nach Februar wieder 31. wird. */
  anchorDay?: number;
}

export function nextOccurrence(from: IsoDate, r: Recurrence): IsoDate {
  const n = Math.max(1, Math.floor(r.interval));
  switch (r.freq) {
    case "daily":
      return addDays(from, n);
    case "weekly":
      return addDays(from, 7 * n);
    case "monthly":
      return addMonths(from, n, r.anchorDay);
    case "yearly":
      return addMonths(from, 12 * n, r.anchorDay);
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Uhrzeit "HH:MM" (24 Stunden) in einer Zeitzone. */
export function timeIn(timeZone: string, now: Date = new Date()): string {
  const p = wallClock(timeZone, now.getTime());
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Minuten seit Mitternacht für "HH:MM". */
export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function wallClock(timeZone: string, ms: number) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(ms))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return values;
}

/** Abstand der Ortszeit zu UTC in Millisekunden (Berlin: +1 h im Winter, +2 h im Sommer). */
function offsetAt(timeZone: string, ms: number): number {
  const p = wallClock(timeZone, ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * Der Zeitpunkt, an dem die Uhr in `timeZone` am Tag `date` die Zeit `time` zeigt. Den Versatz zu UTC liefert die
 * Zeitzonen-Datenbank (Sommerzeit inklusive). Fällt die Zeit in die Lücke der Zeitumstellung (Frühjahr, 02:30),
 * gilt der Zeitpunkt eine Stunde später; doppelte Zeiten (Herbst) gelten beim ersten Vorkommen.
 */
export function zonedTime(date: IsoDate, time: string, timeZone: string): Date {
  const [y, m, d] = parts(date);
  const wall = Date.UTC(y, m - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  const before = wall - offsetAt(timeZone, wall - 12 * 3_600_000);
  const after = wall - offsetAt(timeZone, wall + 12 * 3_600_000);
  // Erster Kandidat, dessen Ortszeit wirklich der gesuchten Zeit entspricht
  for (const ms of [Math.min(before, after), Math.max(before, after)]) {
    if (ms + offsetAt(timeZone, ms) === wall) return new Date(ms);
  }
  // Lücke der Zeitumstellung: mit dem Versatz von davor rechnen (02:30 → 03:30 Sommerzeit)
  return new Date(before);
}

/** Tage von a bis b (b später = positiv). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  const [ya, ma, da] = parts(a);
  const [yb, mb, db] = parts(b);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** Wochentag, Montag = 0 … Sonntag = 6. */
export function isoWeekday(date: IsoDate): number {
  const [y, m, d] = parts(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** ISO-Woche als "JJJJ-Www" (Woche mit dem ersten Donnerstag ist Woche 1). */
export function weekKeyOf(date: IsoDate): string {
  const thursday = addDays(date, 3 - isoWeekday(date));
  const year = Number(thursday.slice(0, 4));
  const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Montag und Sonntag einer ISO-Woche "JJJJ-Www". */
export function weekRange(key: string): { start: IsoDate; end: IsoDate; weekNumber: number } {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) throw new Error(`Ungültige Woche: ${key}`);
  const year = Number(m[1]);
  const weekNumber = Number(m[2]);
  const jan4 = `${year}-01-04`;
  const monday1 = addDays(jan4, -isoWeekday(jan4));
  const start = addDays(monday1, (weekNumber - 1) * 7);
  return { start, end: addDays(start, 6), weekNumber };
}
