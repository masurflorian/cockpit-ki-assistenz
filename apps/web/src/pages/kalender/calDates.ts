import type { CalendarEvent, EventOccurrence } from "@cockpit/shared";
import { addDays, shortWeekday } from "../essen/dates";

export const MONTHS = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];

/** "2026-11" aus einem Tag */
export const monthOf = (iso: string) => iso.slice(0, 7);

/** Monat verschieben: shiftMonth("2026-12", 1) = "2027-01" */
export function shiftMonth(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}

export const lastDay = (ym: string) => {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0));
  return d.toISOString().slice(0, 10);
};

/** Zellen des Monatsrasters ab Montag; iso null = Leerfeld vor dem 1. */
export function monthCells(ym: string): { key: string; iso: string | null }[] {
  const first = `${ym}-01`;
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const days = Number(lastDay(ym).slice(8));
  return [
    ...Array.from({ length: offset }, (_, i) => ({ key: `leer-${i}`, iso: null })),
    ...Array.from({ length: days }, (_, i) => {
      const iso = addDays(first, i);
      return { key: iso, iso };
    }),
  ];
}

/** „November“, im anderen Jahr „Januar 2027“ */
export function monthTitle(ym: string, today: string): string {
  const name = MONTHS[Number(ym.slice(5, 7)) - 1] ?? "";
  return ym.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${ym.slice(0, 4)}`;
}

/** Vorkommen je Tag (mehrtägige stehen an jedem ihrer Tage), innerhalb des Tages ganztägige zuerst */
export function byDay(list: EventOccurrence[]): Map<string, EventOccurrence[]> {
  const map = new Map<string, EventOccurrence[]>();
  for (const o of list) {
    for (let d = o.date; d <= o.endDate; d = addDays(d, 1)) {
      map.set(d, [...(map.get(d) ?? []), o]);
    }
  }
  for (const l of map.values())
    l.sort((a, b) =>
      a.allDay !== b.allDay
        ? a.allDay
          ? -1
          : 1
        : (a.startTime ?? "").localeCompare(b.startTime ?? ""),
    );
  return map;
}

/** Linke Spalte einer Terminzeile: „09:00“ oder „ganzt.“ */
export const timeLabel = (o: Pick<EventOccurrence, "allDay" | "startTime">) =>
  o.allDay ? "ganzt." : (o.startTime ?? "");

/** Kopf einer Agenda-Gruppe: „Mi 18.11. · Heute“ */
export function dayHead(iso: string, today: string): string {
  const base = `${shortWeekday(iso)} ${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}.`;
  if (iso === today) return `${base} · Heute`;
  if (iso === addDays(today, 1)) return `${base} · Morgen`;
  return base;
}

/** Herkunft für das Termin-Detail */
export function sourceLabel(e: Pick<CalendarEvent, "source" | "externalCalendar">): string {
  if (e.source === "google") return `Google · ${e.externalCalendar ?? "Kalender"}`;
  if (e.source === "vertrag") return "Aus Vertrag";
  return "Cockpit";
}

/** Zeit im Detail: „09:00 bis 10:00 Uhr“, „ganztägig“, „ganztägig bis 22.11.“ */
export function timeLong(
  e: Pick<CalendarEvent, "allDay" | "startTime" | "endTime" | "startDate" | "endDate">,
) {
  if (e.allDay)
    return e.endDate > e.startDate
      ? `ganztägig bis ${Number(e.endDate.slice(8))}.${Number(e.endDate.slice(5, 7))}.`
      : "ganztägig";
  return e.endTime ? `${e.startTime} bis ${e.endTime} Uhr` : `${e.startTime} Uhr`;
}
