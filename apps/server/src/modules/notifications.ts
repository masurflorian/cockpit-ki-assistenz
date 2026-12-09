import { and, eq } from "drizzle-orm";
import type { ChatStore } from "../chat/history.js";
import type { Db } from "../db/index.js";
import { notificationLog } from "../db/schema.js";
import {
  addDays,
  daysBetween,
  type IsoDate,
  minutesOf,
  timeIn,
  todayIn,
  zonedTime,
} from "../lib/time.js";
import { newId } from "../lib/tx.js";
import { getSetting, type NotificationSettings } from "../settings.js";
import type { ContractService } from "./contracts.js";
import type { CookbookService } from "./cookbook.js";
import type { EventService } from "./events.js";
import type { MailService } from "./mails.js";
import type { PushPayload, PushService } from "./push.js";
import type { ReminderService } from "./reminders.js";
import type { TodoService } from "./todos.js";

type Kind = "overview" | "event" | "deadline" | "reminder" | "mealask";

/** Eine Meldung, die in diesem Moment gesendet werden darf. */
interface Due {
  kind: Kind;
  refKey: string;
  payload: Omit<PushPayload, "title">;
  /** Zusätzlich als Nachricht der Assistentin im Chat ablegen (nach erfolgreichem Versand) */
  chat?: string;
  /** Nach dem Versand aufrufen (z. B. Erinnerung als gesendet markieren) */
  after?: () => void;
}

const MINUTE = 60_000;
/** So spät darf der Tagesüberblick nach seiner Uhrzeit noch kommen */
const OVERVIEW_GRACE = 3 * 60 * MINUTE;
/** So spät darf eine Termin-Erinnerung noch kommen (nie nach Beginn) */
const EVENT_GRACE = 10 * MINUTE;
/** Fristen im Tagesüberblick: wie das Modul „Fristen“ auf Heute */
const OVERVIEW_DEADLINE_DAYS = 30;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayMonth = (date: IsoDate) => `${date.slice(8, 10)}.${date.slice(5, 7)}.`;

export interface SchedulerDeps {
  db: Db;
  push: PushService;
  todos: TodoService;
  events: EventService;
  contracts: ContractService;
  /** Wichtige neue Mails (Etappe 8b); ohne: kein Mail-Push */
  mails?: MailService;
  /** Erinnerungen auf Zuruf und Nachfrage zum Essen; ohne: nicht aktiv */
  reminders?: ReminderService;
  cookbook?: CookbookService;
  /** Hier landen Erinnerung und Essensfrage zusätzlich als Nachricht im Chat */
  chat?: ChatStore;
  timeZone: string;
  /** Für Tests: Fehler sichtbar machen statt nur zu loggen */
  onError?: (e: unknown) => void;
}

/**
 * Planer für Benachrichtigungen (Tagesüberblick, Termin-Erinnerung, Vertragsfristen). `tick` wird jede Minute mit
 * der aktuellen Zeit aufgerufen; welche Meldungen schon gesendet sind, steht in `notification_log`. Dadurch kommt
 * nichts doppelt, auch nicht nach einem Neustart. Gesendet wird nur, was gerade fällig ist (mit einer kurzen
 * Kulanzzeit): Wer Benachrichtigungen erst später aktiviert, bekommt keinen Schwall alter Meldungen.
 */
export class NotificationScheduler {
  private running = false;

  constructor(private readonly deps: SchedulerDeps) {}

  /** Ein Durchlauf. Wirft nie: Fehler werden geloggt, der nächste Durchlauf versucht es erneut. */
  async tick(now: Date): Promise<void> {
    if (this.running) return; // der vorige Durchlauf sendet noch
    this.running = true;
    try {
      await this.run(now);
    } catch (e) {
      (this.deps.onError ?? ((err) => console.error("Benachrichtigungen:", err)))(e);
    } finally {
      this.running = false;
    }
  }

  private async run(now: Date): Promise<void> {
    const { db, push } = this.deps;
    if (!push.configured || push.list().length === 0) return;
    const settings = getSetting(db, "notifications");
    // Auch verspätet (z. B. nach einem Neustart) wird in der Ruhezeit nichts gesendet
    if (this.inQuiet(now, settings)) return;
    const title = getSetting(db, "assistant").name;
    for (const due of this.dueAt(now, settings)) {
      if (this.wasSent(due.kind, due.refKey)) continue;
      const result = await push.send({ title, ...due.payload });
      // Nur protokollieren, wenn ein Gerät die Meldung bekommen hat; sonst beim nächsten Durchlauf erneut
      if (result.sent > 0) {
        this.record(due.kind, due.refKey, result.sent, now);
        due.after?.();
        if (due.chat) this.postChat(due.chat);
      }
    }
    if (settings.mails) await this.mailPush(now, settings, title);
  }

  /**
   * Wichtige neue Mails: eine Meldung je Durchlauf, mehrere als Sammel-Nachricht. Text als feste Vorlage
   * (Absender und Betreff sind fremder Text, landen aber nur gekürzt und einzeilig in der Meldung).
   */
  private async mailPush(now: Date, s: NotificationSettings, title: string) {
    const mails = this.deps.mails;
    if (!mails) return;
    const pending = mails.pendingPush(now);
    if (pending.length === 0) return;
    const line = (t: string, max: number) => t.replace(/\s+/g, " ").trim().slice(0, max);
    const sender = (from: string) =>
      line(/^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/.exec(from)?.[1]?.trim() || from, 60);
    const first = pending[0];
    const body = s.hideContent
      ? pending.length === 1
        ? "Neue wichtige Mail."
        : `${pending.length} neue wichtige Mails.`
      : pending.length === 1 && first
        ? `Neue wichtige Mail von ${sender(first.from)}: ${line(first.subject, 80)}`
        : `${pending.length} neue wichtige Mails: ${[...new Set(pending.map((m) => sender(m.from)))].slice(0, 3).join(", ")}${pending.length > 3 ? " …" : ""}`;
    const result = await this.deps.push.send({
      title,
      body,
      url: pending.length === 1 && first ? `/mail/${first.id}` : "/buero/mails",
      tag: "mail",
    });
    if (result.sent > 0) mails.markPushed(pending.map((m) => m.id));
  }

  /** Nachricht der Assistentin im aktuellen Gespräch ablegen (Fehler dürfen den Versand nicht stören) */
  private postChat(text: string) {
    const chat = this.deps.chat;
    if (!chat) return;
    try {
      const session = chat.activeSession();
      const messages = chat.load(session.id);
      messages.push({ id: newId(), role: "assistant", parts: [{ type: "text", text }] });
      chat.save(session.id, messages);
    } catch (e) {
      console.error("Chat-Nachricht:", e);
    }
  }

  private reminderDue(now: Date): Due[] {
    const reminders = this.deps.reminders;
    if (!reminders) return [];
    reminders.expire(now);
    return reminders.due(now).map((r) => ({
      kind: "reminder" as const,
      refKey: r.id,
      payload: { body: `Erinnerung: ${r.text}`, url: "/", tag: `reminder-${r.id}` },
      chat: `Erinnerung: ${r.text}`,
      after: () => reminders.markSent(r.id, now),
    }));
  }

  /** Abends fragen, ob das heutige Essen gekocht wurde; nur wenn eins geplant und nicht abgehakt ist */
  private mealAsk(now: Date, s: NotificationSettings): Due[] {
    const cookbook = this.deps.cookbook;
    if (!cookbook) return [];
    const tz = this.deps.timeZone;
    const date = todayIn(tz, now);
    const at = this.afterQuiet(zonedTime(date, s.mealAsk.time, tz), s);
    if (todayIn(tz, at) !== date || now < at || now.getTime() > at.getTime() + OVERVIEW_GRACE)
      return [];
    // Mehrere Essen am Tag (Mittag, Abendbrot, Kuchen …): eine Frage für alle, nicht eine je Gericht
    const open = cookbook.meals(date, date).filter((m) => !m.cooked);
    const first = open[0];
    if (!first) return [];
    const names = open.map((m) => m.dish);
    const list =
      names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} und ${names.at(-1)}`;
    const quoted = open.map((m) => `„${m.dish}“`);
    const quotedList =
      quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} und ${quoted.at(-1)}`;
    return [
      {
        kind: "mealask" as const,
        refKey: `${date}:${first.id}`,
        payload: {
          body: s.hideContent ? "Eine Frage zum Essen." : `Hast du heute ${list} gekocht?`,
          url: "/",
          tag: `mealask-${date}`,
        },
        chat:
          open.length === 1
            ? `Hast du heute ${quotedList} gekocht? Wie war es (1 bis 5), und gab es etwas zu ändern?`
            : `Hast du heute ${quotedList} gekocht? Wie war es jeweils (1 bis 5), und gab es etwas zu ändern?`,
      },
    ];
  }

  private wasSent(kind: Kind, refKey: string): boolean {
    return Boolean(
      this.deps.db
        .select({ id: notificationLog.id })
        .from(notificationLog)
        .where(and(eq(notificationLog.kind, kind), eq(notificationLog.refKey, refKey)))
        .get(),
    );
  }

  private record(kind: Kind, refKey: string, devices: number, now: Date) {
    this.deps.db
      .insert(notificationLog)
      .values({ id: newId(), kind, refKey, sentAt: now.toISOString(), devices })
      .onConflictDoNothing()
      .run();
  }

  /** Alle Meldungen, die zum Zeitpunkt `now` fällig sind (ohne Blick ins Protokoll). */
  dueAt(now: Date, s: NotificationSettings): Due[] {
    return [
      ...(s.overview.on ? this.overview(now, s) : []),
      ...(s.events.on ? this.eventReminders(now, s) : []),
      ...(s.deadlines.on ? this.deadlines(now, s) : []),
      ...(s.reminders.on ? this.reminderDue(now) : []),
      ...(s.mealAsk.on ? this.mealAsk(now, s) : []),
    ];
  }

  /**
   * Fälligkeit nach Ruhezeit: Fällt der Zeitpunkt in die Ruhezeit, wartet die Meldung bis zu deren Ende.
   * Gibt den (ggf. verschobenen) Zeitpunkt zurück.
   */
  private afterQuiet(at: Date, s: NotificationSettings): Date {
    if (!this.inQuiet(at, s)) return at;
    const tz = this.deps.timeZone;
    const date = todayIn(tz, at);
    // Über Mitternacht (z. B. 22:00 bis 07:00) und schon nach dem Beginn: Ende ist am nächsten Morgen
    const nextDay =
      minutesOf(s.quiet.from) > minutesOf(s.quiet.to) &&
      minutesOf(timeIn(tz, at)) >= minutesOf(s.quiet.from);
    return zonedTime(nextDay ? addDays(date, 1) : date, s.quiet.to, tz);
  }

  private inQuiet(at: Date, { quiet }: NotificationSettings): boolean {
    if (!quiet.on || quiet.from === quiet.to) return false;
    const m = minutesOf(timeIn(this.deps.timeZone, at));
    const from = minutesOf(quiet.from);
    const to = minutesOf(quiet.to);
    return from < to ? m >= from && m < to : m >= from || m < to;
  }

  private overview(now: Date, s: NotificationSettings): Due[] {
    const tz = this.deps.timeZone;
    const date = todayIn(tz, now);
    const at = this.afterQuiet(zonedTime(date, s.overview.time, tz), s);
    // Verschiebt die Ruhezeit den Überblick auf den nächsten Tag, trifft er nicht mehr zu
    if (todayIn(tz, at) !== date) return [];
    if (now < at || now.getTime() > at.getTime() + OVERVIEW_GRACE) return [];

    const due = this.deps.todos.dueUntil(date);
    // Fristen-Todos und -Termine (Quelle „vertrag“) zählen als Frist, nicht doppelt
    const todos = [...due.overdue, ...due.today].filter((t) => t.source !== "vertrag").length;
    const events = this.deps.events.list(date, date).filter((e) => e.source !== "vertrag").length;
    const deadlines = this.deps.contracts
      .list({ status: "laeuft" })
      .filter(
        (c) =>
          c.cancelBy != null &&
          c.cancelBy >= date &&
          daysBetween(date, c.cancelBy) <= OVERVIEW_DEADLINE_DAYS,
      ).length;
    if (todos + events + deadlines === 0) return [];

    const parts = [
      events > 0 ? plural(events, "Termin", "Termine") : null,
      todos > 0 ? plural(todos, "Todo", "Todos") : null,
      deadlines > 0 ? plural(deadlines, "Frist", "Fristen") : null,
    ].filter(Boolean);
    return [
      {
        kind: "overview",
        refKey: date,
        payload: {
          body: s.hideContent ? "Dein Tagesüberblick liegt bereit." : `Heute: ${parts.join(", ")}.`,
          url: "/",
          tag: `overview-${date}`,
        },
      },
    ];
  }

  private eventReminders(now: Date, s: NotificationSettings): Due[] {
    const tz = this.deps.timeZone;
    const date = todayIn(tz, now);
    const lead = s.events.minutesBefore * MINUTE;
    const out: Due[] = [];
    // Heute und morgen: ein Termin kurz nach Mitternacht wird schon am Vorabend erinnert
    for (const e of this.deps.events.list(date, addDays(date, 1))) {
      if (e.allDay || !e.startTime || e.source === "vertrag") continue;
      const start = zonedTime(e.date, e.startTime, tz);
      const at = this.afterQuiet(new Date(start.getTime() - lead), s);
      const latest = Math.min(at.getTime() + EVENT_GRACE, start.getTime());
      if (now < at || now.getTime() >= latest) continue;
      const minutes = Math.ceil((start.getTime() - now.getTime()) / MINUTE);
      const where = e.location ? `${e.startTime}, ${e.location}` : e.startTime;
      out.push({
        kind: "event",
        refKey: `${e.eventId}:${e.date}:${e.startTime}`,
        payload: {
          body: s.hideContent
            ? "Du hast einen Termin."
            : `In ${minutes} Min: ${e.title} (${where})`,
          url: "/kalender",
          tag: `event-${e.eventId}-${e.date}`,
        },
      });
    }
    return out;
  }

  private deadlines(now: Date, s: NotificationSettings): Due[] {
    const tz = this.deps.timeZone;
    const date = todayIn(tz, now);
    const out: Due[] = [];
    for (const c of this.deps.contracts.list({ status: "laeuft" })) {
      if (!c.cancelBy || c.cancelBy <= date) continue;
      for (const n of s.deadlines.daysBefore) {
        if (addDays(c.cancelBy, -n) !== date) continue;
        const at = this.afterQuiet(zonedTime(date, s.deadlines.time, tz), s);
        // Gilt bis zum Ende dieses Tages; verschiebt die Ruhezeit sie auf morgen, entfällt die Stufe
        if (todayIn(tz, at) !== date || now < at) continue;
        const what = `Kündigung ${c.title ? `${c.provider} ${c.title}` : c.provider} bis ${dayMonth(c.cancelBy)}`;
        out.push({
          kind: "deadline",
          refKey: `${c.id}:${c.cancelBy}:${n}`,
          payload: {
            body: s.hideContent
              ? "Eine Frist rückt näher."
              : n === 1
                ? `Morgen läuft die Frist ab: ${what}`
                : `Frist in ${n} Tagen: ${what}`,
            url: "/vertraege",
            tag: `deadline-${c.id}`,
          },
        });
      }
    }
    return out;
  }
}
