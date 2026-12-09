import { createHash } from "node:crypto";
import type { CalendarEvent } from "@cockpit/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { googleEventMap } from "../db/schema.js";
import { addDays, nowIso, todayIn } from "../lib/time.js";
import type { EventService, ExternalEvent } from "../modules/events.js";
import { getSetting, setSetting } from "../settings.js";
import type { GoogleClient } from "./client.js";

const BASE = "https://www.googleapis.com/calendar/v3";
const COCKPIT_CALENDAR = "Cockpit";
/** Zeitraum, der aus anderen Google-Kalendern gelesen wird: ab 7 Tagen zurück bis ca. ein halbes Jahr voraus */
const PAST_DAYS = 7;
const FUTURE_DAYS = 180;

interface GCalendar {
  id: string;
  summary?: string;
  summaryOverride?: string;
  selected?: boolean;
  primary?: boolean;
}
interface GEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
}

export interface ReadCalendar {
  id: string;
  name: string;
  /** Termine aus diesem Kalender werden übernommen (nur lesen) */
  enabled: boolean;
  primary: boolean;
}

export interface SyncResult {
  skipped?: string;
  created: number;
  updated: number;
  deleted: number;
  calendarsRead: number;
  eventsRead: number;
}

const FREQ = { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" } as const;

function rrule(e: CalendarEvent): string[] | undefined {
  const r = e.recurrence;
  if (!r) return undefined;
  const parts = [`FREQ=${FREQ[r.freq]}`, `INTERVAL=${r.interval}`];
  if (r.freq === "monthly" && r.anchorDay)
    parts.push(`BYMONTHDAY=${r.anchorDay > 28 ? -1 : r.anchorDay}`);
  return [`RRULE:${parts.join(";")}`];
}

const plusHour = (time: string) => {
  const m = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 60;
  const c = Math.min(m, 23 * 60 + 59);
  return `${String(Math.floor(c / 60)).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`;
};

/** Cockpit-Termin → Google-Termin. Ohne Ende gilt eine Stunde (wie bei der Überschneidungsprüfung). */
export function toGoogle(e: CalendarEvent, timeZone: string) {
  const when = e.allDay
    ? { start: { date: e.startDate }, end: { date: addDays(e.endDate, 1) } }
    : {
        start: { dateTime: `${e.startDate}T${e.startTime}:00`, timeZone },
        end: {
          dateTime: `${e.startDate}T${e.endTime ?? plusHour(e.startTime as string)}:00`,
          timeZone,
        },
      };
  return {
    summary: e.title,
    ...(e.notes ? { description: e.notes } : {}),
    ...(e.location ? { location: e.location } : {}),
    ...when,
    ...(rrule(e) ? { recurrence: rrule(e) } : {}),
    extendedProperties: { private: { cockpitId: e.id } },
  };
}

function localParts(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

/** Google-Termin → Cockpit-Format (Berliner Ortszeit). Übernachttermine enden bei uns um 23:59. */
export function fromGoogle(g: GEvent, timeZone: string): ExternalEvent | null {
  if (g.status === "cancelled") return null;
  const base = {
    id: g.id,
    title: g.summary?.trim() || "(ohne Titel)",
    notes: g.description ?? null,
    location: g.location ?? null,
  };
  if (g.start.date) {
    const end = g.end.date ? addDays(g.end.date, -1) : g.start.date;
    return {
      ...base,
      startDate: g.start.date,
      endDate: [end, g.start.date].sort().pop() as string,
      allDay: true,
      startTime: null,
      endTime: null,
    };
  }
  if (!g.start.dateTime) return null;
  const s = localParts(g.start.dateTime, timeZone);
  const e = g.end.dateTime ? localParts(g.end.dateTime, timeZone) : null;
  const sameDay = e?.date === s.date && e.time > s.time;
  return {
    ...base,
    startDate: s.date,
    endDate: s.date,
    allDay: false,
    startTime: s.time,
    endTime: sameDay ? (e?.time ?? null) : e && e.date !== s.date ? "23:59" : null,
  };
}

export class CalendarSync {
  /** Nur im echten Betrieb: Änderungen stoßen den Abgleich verzögert an. */
  autoKick = false;
  private running: Promise<SyncResult> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Db,
    private readonly google: GoogleClient,
    private readonly events: EventService,
    private readonly timeZone: string,
  ) {}

  /** Abgleich in ein paar Sekunden anstoßen (mehrere Änderungen werden zusammengefasst). */
  kick(): void {
    if (!this.autoKick || !this.google.status().connected) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run().catch(() => undefined), 4000);
    this.timer.unref();
  }

  /** Läuft nie doppelt: gleichzeitige Aufrufe teilen sich denselben Durchlauf. */
  run(): Promise<SyncResult> {
    if (!this.running) this.running = this.once().finally(() => (this.running = null));
    return this.running;
  }

  private async once(): Promise<SyncResult> {
    const result: SyncResult = {
      created: 0,
      updated: 0,
      deleted: 0,
      calendarsRead: 0,
      eventsRead: 0,
    };
    if (!this.google.status().connected)
      return { ...result, skipped: "Google ist nicht verbunden." };
    try {
      const calendarId = await this.ensureCalendar();
      await this.push(calendarId, result);
      await this.pull(calendarId, result);
      setSetting(this.db, "google", {
        ...getSetting(this.db, "google"),
        lastSyncAt: nowIso(),
        lastError: null,
      });
      return result;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unbekannter Fehler";
      setSetting(this.db, "google", { ...getSetting(this.db, "google"), lastError: message });
      throw e;
    }
  }

  private async ensureCalendar(): Promise<string> {
    const list = await this.google.api<{ items?: GCalendar[] }>(`${BASE}/users/me/calendarList`);
    const known = getSetting(this.db, "google").calendarId;
    let found =
      list.items?.find((c) => c.id === known) ??
      list.items?.find((c) => c.summary === COCKPIT_CALENDAR);
    if (!found)
      found = await this.google.api<GCalendar>(`${BASE}/calendars`, {
        method: "POST",
        body: { summary: COCKPIT_CALENDAR, timeZone: this.timeZone },
      });
    if (found.id !== known)
      setSetting(this.db, "google", { ...getSetting(this.db, "google"), calendarId: found.id });
    return found.id;
  }

  /** Cockpit → Google (einseitig): neue anlegen, geänderte aktualisieren, gelöschte entfernen. */
  private async push(calendarId: string, result: SyncResult): Promise<void> {
    const cal = `${BASE}/calendars/${encodeURIComponent(calendarId)}/events`;
    const live = this.events.syncable();
    const liveIds = new Set(live.map((e) => e.id));
    const mapped = new Map(
      this.db
        .select()
        .from(googleEventMap)
        .all()
        .map((m) => [m.eventId, m]),
    );

    for (const e of live) {
      const payload = toGoogle(e, this.timeZone);
      const hash = createHash("sha1").update(JSON.stringify(payload)).digest("hex");
      const m = mapped.get(e.id);
      if (m?.hash === hash) continue;
      let googleId = m?.googleId;
      if (googleId) {
        try {
          await this.google.api(`${cal}/${encodeURIComponent(googleId)}`, {
            method: "PUT",
            body: payload,
          });
          result.updated++;
        } catch (err) {
          if ((err as { status?: number }).status !== 404) throw err;
          googleId = undefined; // in Google gelöscht: neu anlegen
        }
      }
      if (!googleId) {
        googleId = (await this.google.api<{ id: string }>(cal, { method: "POST", body: payload }))
          .id;
        result.created++;
      }
      const row = { eventId: e.id, googleId, hash, syncedAt: nowIso() };
      this.db
        .insert(googleEventMap)
        .values(row)
        .onConflictDoUpdate({ target: googleEventMap.eventId, set: row })
        .run();
    }

    for (const m of mapped.values()) {
      if (liveIds.has(m.eventId)) continue;
      try {
        await this.google.api(`${cal}/${encodeURIComponent(m.googleId)}`, { method: "DELETE" });
        result.deleted++;
      } catch (err) {
        if ((err as { status?: number }).status !== 404) throw err;
      }
      this.db.delete(googleEventMap).where(eq(googleEventMap.eventId, m.eventId)).run();
    }
  }

  private isEnabled(c: GCalendar): boolean {
    const flag = getSetting(this.db, "google").readCalendars[c.id];
    return flag ?? c.primary === true; // ohne Auswahl: nur der Hauptkalender
  }

  /** Alle Google-Kalender außer „Cockpit“ mit der Auswahl, was übernommen wird. */
  async calendars(): Promise<ReadCalendar[]> {
    const list = await this.google.api<{ items?: GCalendar[] }>(`${BASE}/users/me/calendarList`);
    const own = getSetting(this.db, "google").calendarId;
    return (list.items ?? [])
      .filter((c) => c.id !== own && c.summary !== COCKPIT_CALENDAR)
      .map((c) => ({
        id: c.id,
        name: c.summaryOverride ?? c.summary ?? c.id,
        enabled: this.isEnabled(c),
        primary: c.primary === true,
      }));
  }

  /** Übernehmen an/aus für einen Kalender; die Termine werden beim nächsten Abgleich geholt bzw. entfernt. */
  setCalendarEnabled(id: string, enabled: boolean): void {
    const g = getSetting(this.db, "google");
    setSetting(this.db, "google", { ...g, readCalendars: { ...g.readCalendars, [id]: enabled } });
  }

  /** Andere Google-Kalender → Cockpit (nur lesen, nur die ausgewählten). */
  private async pull(cockpitCalendarId: string, result: SyncResult): Promise<void> {
    const list = await this.google.api<{ items?: GCalendar[] }>(`${BASE}/users/me/calendarList`);
    const others = (list.items ?? []).filter(
      (c) => c.id !== cockpitCalendarId && c.summary !== COCKPIT_CALENDAR && this.isEnabled(c),
    );
    const today = todayIn(this.timeZone);
    const min = `${addDays(today, -PAST_DAYS)}T00:00:00Z`;
    const max = `${addDays(today, FUTURE_DAYS)}T00:00:00Z`;
    for (const c of others) {
      const q = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "250",
        timeMin: min,
        timeMax: max,
      });
      const res = await this.google.api<{ items?: GEvent[] }>(
        `${BASE}/calendars/${encodeURIComponent(c.id)}/events?${q}`,
      );
      const items = (res.items ?? [])
        .map((g) => fromGoogle(g, this.timeZone))
        .filter((x): x is ExternalEvent => x !== null);
      this.events.syncExternal(c.id, c.summaryOverride ?? c.summary ?? c.id, items);
      result.calendarsRead++;
      result.eventsRead += items.length;
    }
    this.events.dropExternalExcept(others.map((c) => c.id));
  }
}
