import {
  type CalendarEvent,
  type EventCreate,
  type EventOccurrence,
  type EventPatch,
  type Recurrence,
  RecurrenceSchema,
} from "@cockpit/shared";
import { and, eq, inArray, isNull, like, lte } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { events } from "../db/schema.js";
import { AppError, conflict, notFound } from "../lib/errors.js";
import { addDays, daysBetween, isIsoDate, nextOccurrence, nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

type Row = typeof events.$inferSelect;

function parseRecurrence(json: string | null): Recurrence | null {
  if (!json) return null;
  const parsed = RecurrenceSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

function toDto(row: Row): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    location: row.location,
    startDate: row.startDate,
    endDate: row.endDate,
    allDay: row.allDay,
    startTime: row.startTime,
    endTime: row.endTime,
    recurrence: parseRecurrence(row.recurrenceJson),
    source: row.source,
    externalCalendar: row.externalCalendar,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const DEFAULT_MINUTES = 60;

/** Überschneiden sich zwei Termine mit Uhrzeit am selben Tag? (Ohne Ende gilt eine Stunde.) */
export function overlaps(a: EventOccurrence, b: EventOccurrence): boolean {
  if (a.allDay || b.allDay || !a.startTime || !b.startTime || a.date !== b.date) return false;
  const aStart = minutes(a.startTime);
  const bStart = minutes(b.startTime);
  const aEnd = a.endTime ? minutes(a.endTime) : aStart + DEFAULT_MINUTES;
  const bEnd = b.endTime ? minutes(b.endTime) : bStart + DEFAULT_MINUTES;
  return aStart < bEnd && bStart < aEnd;
}

/** Alle Paare von Terminen einer Liste, die sich überschneiden. */
export function findOverlaps(list: EventOccurrence[]): [EventOccurrence, EventOccurrence][] {
  const pairs: [EventOccurrence, EventOccurrence][] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i] as EventOccurrence;
      const b = list[j] as EventOccurrence;
      if (overlaps(a, b)) pairs.push([a, b]);
    }
  }
  return pairs;
}

const byTime = (a: EventOccurrence, b: EventOccurrence) =>
  a.date.localeCompare(b.date) ||
  Number(b.allDay) - Number(a.allDay) ||
  (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
  a.title.localeCompare(b.title, "de");

/** Ankertag merken, damit „jeden 31.“ nach Februar wieder auf den 31. springt. */
function withAnchor(r: Recurrence | null | undefined, start: string): string | null {
  if (!r) return null;
  const anchorDay =
    r.anchorDay ??
    (r.freq === "monthly" || r.freq === "yearly" ? Number(start.slice(8)) : undefined);
  return JSON.stringify({ ...r, ...(anchorDay ? { anchorDay } : {}) });
}

/** Ein aus Google gelesener Termin in unserem Format. */
export interface ExternalEvent {
  id: string;
  title: string;
  notes: string | null;
  location: string | null;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
}

export interface EventResult {
  event: CalendarEvent;
  changes: Change[];
  /** Termine mit Uhrzeit, die sich mit diesem überschneiden (kein Fehler, nur Hinweis) */
  conflicts: EventOccurrence[];
}

export class EventService {
  constructor(private readonly db: Db) {}

  /** Wird nach jeder Änderung aufgerufen (z. B. um den Google-Abgleich anzustoßen). */
  onChange: (() => void) | null = null;

  readonly adapter: EntityAdapter = {
    afterChange: () => this.onChange?.(),
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Row;
      this.db.insert(events).values(r).onConflictDoUpdate({ target: events.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(events).where(eq(events.id, id)).run();
    },
  };

  private row(id: string): Row | undefined {
    return this.db.select().from(events).where(eq(events.id, id)).get();
  }

  private live(id: string): Row {
    const row = this.row(id);
    if (!row || row.deletedAt) throw notFound("Termin");
    return row;
  }

  private editable(id: string, fromSource = false): Row {
    const row = this.live(id);
    if (row.source === "vertrag" && !fromSource) {
      throw conflict("Dieser Termin gehört zu einem Vertrag und wird dort geändert.");
    }
    if (row.source === "google") {
      throw conflict("Dieser Termin stammt aus einem Google-Kalender und ist nur lesbar.");
    }
    return row;
  }

  get(id: string): CalendarEvent {
    return toDto(this.live(id));
  }

  /** Vorkommen eines Termins im Zeitraum (bei Wiederholung berechnet, nicht gespeichert). */
  private occurrencesOf(row: Row, from: string, to: string): EventOccurrence[] {
    const span = daysBetween(row.startDate, row.endDate);
    const rec = parseRecurrence(row.recurrenceJson);
    const make = (date: string): EventOccurrence => ({
      eventId: row.id,
      title: row.title,
      notes: row.notes,
      location: row.location,
      date,
      endDate: addDays(date, span),
      allDay: row.allDay,
      startTime: row.startTime,
      endTime: row.endTime,
      recurring: rec !== null,
      freq: rec?.freq ?? null,
      source: row.source,
      externalCalendar: row.externalCalendar,
    });
    if (!rec) return row.endDate >= from && row.startDate <= to ? [make(row.startDate)] : [];
    const out: EventOccurrence[] = [];
    let d = row.startDate;
    for (let guard = 0; d <= to && guard < 20_000; guard++) {
      if (addDays(d, span) >= from) out.push(make(d));
      d = nextOccurrence(d, rec);
    }
    return out;
  }

  /** Alle Termine (mit Wiederholungen) von `from` bis `to` (inklusive), nach Zeit sortiert. */
  list(from: string, to: string): EventOccurrence[] {
    if (!isIsoDate(from) || !isIsoDate(to) || to < from)
      throw new AppError(400, "Ungültiger Zeitraum");
    if (daysBetween(from, to) > 800)
      throw new AppError(400, "Zeitraum zu groß (höchstens ca. zwei Jahre)");
    const rows = this.db
      .select()
      .from(events)
      .where(and(isNull(events.deletedAt), lte(events.startDate, to)))
      .all();
    return rows.flatMap((r) => this.occurrencesOf(r, from, to)).sort(byTime);
  }

  /** Überschneidungen eines Termins mit anderen in den nächsten 90 Tagen ab seinem Beginn. */
  private conflictsOf(row: Row): EventOccurrence[] {
    if (row.allDay || !row.startTime) return [];
    const to = addDays(row.startDate, 90);
    const mine = this.occurrencesOf(row, row.startDate, to);
    const others = this.list(row.startDate, to).filter((o) => o.eventId !== row.id);
    const seen = new Map<string, EventOccurrence>();
    for (const m of mine) {
      for (const o of others) if (overlaps(m, o)) seen.set(`${o.eventId}-${o.date}`, o);
    }
    return [...seen.values()].slice(0, 5);
  }

  /** Prüft und vereinheitlicht die Zeitangaben eines Termins. */
  private normalize(f: {
    startDate: string;
    endDate?: string | null;
    allDay?: boolean;
    startTime?: string | null;
    endTime?: string | null;
  }) {
    if (!isIsoDate(f.startDate)) throw new AppError(400, `Ungültiges Datum: ${f.startDate}`);
    if (f.endDate && !isIsoDate(f.endDate))
      throw new AppError(400, `Ungültiges Datum: ${f.endDate}`);
    if (f.allDay) {
      const endDate = f.endDate ?? f.startDate;
      if (endDate < f.startDate) throw new AppError(400, "Das Ende liegt vor dem Beginn");
      return { allDay: true, endDate, startTime: null, endTime: null };
    }
    if (!f.startTime) {
      throw new AppError(400, "Uhrzeit fehlt – oder den Termin als ganztägig anlegen");
    }
    if (f.endTime && minutes(f.endTime) <= minutes(f.startTime)) {
      throw new AppError(400, "Das Ende muss nach dem Beginn liegen (Termine enden am selben Tag)");
    }
    return {
      allDay: false,
      endDate: f.startDate,
      startTime: f.startTime,
      endTime: f.endTime ?? null,
    };
  }

  create(input: EventCreate, source = "manuell"): EventResult {
    const time = this.normalize({
      startDate: input.startDate,
      endDate: input.endDate,
      allDay: input.allDay ?? false,
      startTime: input.startTime,
      endTime: input.endTime,
    });
    const result: EventResult = inTx(this.db, () => {
      const now = nowIso();
      const id = newId();
      this.db
        .insert(events)
        .values({
          id,
          title: input.title.trim(),
          notes: input.notes?.trim() || null,
          location: input.location?.trim() || null,
          startDate: input.startDate,
          ...time,
          recurrenceJson: withAnchor(input.recurrence, input.startDate),
          source,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const after = this.row(id) as Row;
      return {
        event: toDto(after),
        changes: [{ entityType: "event", entityId: id, before: null, after }],
        conflicts: this.conflictsOf(after),
      };
    });
    this.onChange?.();
    return result;
  }

  update(id: string, patch: EventPatch, fromSource = false): EventResult {
    const result: EventResult = inTx(this.db, () => {
      const before = this.editable(id, fromSource);
      const startDate = patch.startDate ?? before.startDate;
      // Mehrtägige Termine behalten ihre Länge, wenn nur der Beginn verschoben wird
      const span = daysBetween(before.startDate, before.endDate);
      const keptEnd = patch.startDate ? addDays(startDate, span) : before.endDate;
      const allDay = patch.allDay ?? before.allDay;
      const time = this.normalize({
        startDate,
        endDate: patch.endDate === undefined ? keptEnd : patch.endDate,
        allDay,
        startTime: patch.startTime === undefined ? before.startTime : patch.startTime,
        endTime: patch.endTime === undefined ? before.endTime : patch.endTime,
      });
      const recurrence =
        patch.recurrence === undefined ? parseRecurrence(before.recurrenceJson) : patch.recurrence;
      this.db
        .update(events)
        .set({
          title: patch.title?.trim() || before.title,
          notes: patch.notes === undefined ? before.notes : patch.notes?.trim() || null,
          location: patch.location === undefined ? before.location : patch.location?.trim() || null,
          startDate,
          ...time,
          recurrenceJson: withAnchor(recurrence, startDate),
          updatedAt: nowIso(),
        })
        .where(eq(events.id, id))
        .run();
      const after = this.row(id) as Row;
      return {
        event: toDto(after),
        changes: [{ entityType: "event", entityId: id, before, after }],
        conflicts: this.conflictsOf(after),
      };
    });
    this.onChange?.();
    return result;
  }

  /** Löschen = ausblenden (Rückgängig stellt den Termin wieder her). */
  remove(id: string, fromSource = false): { changes: Change[] } {
    const result: { changes: Change[] } = inTx(this.db, () => {
      const before = this.editable(id, fromSource);
      this.db
        .update(events)
        .set({ deletedAt: nowIso(), updatedAt: nowIso() })
        .where(eq(events.id, id))
        .run();
      const after = this.row(id) as Row;
      return { changes: [{ entityType: "event", entityId: id, before, after }] };
    });
    this.onChange?.();
    return result;
  }

  /** Eigene Termine (manuell/Frieda) für den Abgleich nach Google. */
  syncable(): CalendarEvent[] {
    return this.db
      .select()
      .from(events)
      .where(isNull(events.deletedAt))
      .all()
      .filter((r) => r.source !== "google")
      .map(toDto);
  }

  /**
   * Gelesene Google-Termine eines Kalenders ersetzen: neue anlegen, geänderte aktualisieren,
   * verschwundene entfernen. Nur lesbar (source = google), nicht im KI-Protokoll.
   */
  syncExternal(calendarKey: string, calendarName: string, items: ExternalEvent[]): void {
    inTx(this.db, () => {
      const prefix = `${calendarKey}:`;
      const existing = new Map(
        this.db
          .select()
          .from(events)
          .where(and(eq(events.source, "google"), like(events.externalId, `${prefix}%`)))
          .all()
          .map((r) => [r.externalId as string, r]),
      );
      const seen = new Set<string>();
      for (const it of items) {
        const externalId = `${prefix}${it.id}`;
        seen.add(externalId);
        const values = {
          title: it.title.slice(0, 200),
          notes: it.notes?.slice(0, 5000) ?? null,
          location: it.location?.slice(0, 200) ?? null,
          startDate: it.startDate,
          endDate: it.endDate,
          allDay: it.allDay,
          startTime: it.startTime,
          endTime: it.endTime,
          externalCalendar: calendarName,
        };
        const row = existing.get(externalId);
        if (!row) {
          const now = nowIso();
          this.db
            .insert(events)
            .values({
              id: newId(),
              ...values,
              recurrenceJson: null,
              source: "google",
              externalId,
              createdAt: now,
              updatedAt: now,
            })
            .run();
        } else if (
          Object.entries(values).some(([k, v]) => (row as Record<string, unknown>)[k] !== v)
        ) {
          this.db
            .update(events)
            .set({ ...values, updatedAt: nowIso() })
            .where(eq(events.id, row.id))
            .run();
        }
      }
      const gone = [...existing].filter(([key]) => !seen.has(key)).map(([, r]) => r.id);
      if (gone.length > 0) this.db.delete(events).where(inArray(events.id, gone)).run();
    });
  }

  /** Gelesene Termine aus Kalendern entfernen, die nicht mehr vorkommen (Schlüssel = Kalender-Id). */
  dropExternalExcept(calendarKeys: string[]): void {
    const rows = this.db.select().from(events).where(eq(events.source, "google")).all();
    const stale = rows
      .filter((r) => !calendarKeys.some((k) => r.externalId?.startsWith(`${k}:`)))
      .map((r) => r.id);
    if (stale.length > 0) this.db.delete(events).where(inArray(events.id, stale)).run();
  }
}
