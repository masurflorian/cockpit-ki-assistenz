import { and, asc, eq, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { reminders } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { type IsoDate, isIsoDate, zonedTime } from "../lib/time.js";
import { newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

export type Reminder = typeof reminders.$inferSelect;

const MAX_OPEN = 100;
const TEXT_MAX = 200;
/** So lange nach der Zeit darf eine Erinnerung noch kommen (z. B. nach Neustart oder Ruhezeit) */
export const REMINDER_GRACE_MS = 12 * 3600_000;

/** Erinnerungen auf Zuruf. Jede Änderung liefert `Change[]` für Rückgängig. */
export class ReminderService {
  constructor(
    private readonly db: Db,
    private readonly timeZone: string,
  ) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.db.select().from(reminders).where(eq(reminders.id, id)).get(),
    put: (row) => {
      const r = row as Reminder;
      this.db
        .insert(reminders)
        .values(r)
        .onConflictDoUpdate({ target: reminders.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(reminders).where(eq(reminders.id, id)).run();
    },
  };

  open(): Reminder[] {
    return this.db
      .select()
      .from(reminders)
      .where(isNull(reminders.sentAt))
      .orderBy(asc(reminders.remindAt))
      .all();
  }

  create(input: { text: string; date: IsoDate; time: string }, now = new Date()) {
    const text = input.text.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);
    if (!text) throw new AppError(400, "Woran soll ich erinnern?");
    if (!isIsoDate(input.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time))
      throw new AppError(400, "Datum oder Uhrzeit sind ungültig.");
    const at = zonedTime(input.date, input.time, this.timeZone);
    if (at.getTime() <= now.getTime())
      throw new AppError(400, "Dieser Zeitpunkt liegt schon in der Vergangenheit.");
    if (this.open().length >= MAX_OPEN) throw new AppError(400, "Zu viele offene Erinnerungen.");
    const row: Reminder = {
      id: newId(),
      text,
      remindAt: at.toISOString(),
      sentAt: null,
      createdAt: now.toISOString(),
    };
    this.db.insert(reminders).values(row).run();
    const changes: Change[] = [
      { entityType: "reminder", entityId: row.id, before: null, after: row },
    ];
    return { reminder: row, changes };
  }

  remove(id: string): { reminder: Reminder; changes: Change[] } {
    const row = this.db.select().from(reminders).where(eq(reminders.id, id)).get();
    if (!row) throw new AppError(404, "Diese Erinnerung gibt es nicht.");
    this.db.delete(reminders).where(eq(reminders.id, id)).run();
    return {
      reminder: row,
      changes: [{ entityType: "reminder", entityId: id, before: row, after: null }],
    };
  }

  /** Fällige, noch nicht gesendete Erinnerungen (nicht älter als die Kulanzzeit) */
  due(now: Date): Reminder[] {
    const oldest = new Date(now.getTime() - REMINDER_GRACE_MS).toISOString();
    return this.open().filter((r) => r.remindAt <= now.toISOString() && r.remindAt >= oldest);
  }

  /** Alles Abgelaufene ohne Versand aufräumen (länger als Kulanz überfällig) */
  expire(now: Date): number {
    const cutoff = new Date(now.getTime() - REMINDER_GRACE_MS).toISOString();
    const old = this.db
      .select()
      .from(reminders)
      .where(and(isNull(reminders.sentAt), lte(reminders.remindAt, cutoff)))
      .all();
    for (const r of old) this.db.delete(reminders).where(eq(reminders.id, r.id)).run();
    return old.length;
  }

  markSent(id: string, now: Date) {
    this.db.update(reminders).set({ sentAt: now.toISOString() }).where(eq(reminders.id, id)).run();
  }
}
