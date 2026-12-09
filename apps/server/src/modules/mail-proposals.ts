import type { MailProposal } from "@cockpit/shared";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { mailProposals, mails } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import type { RawProposal } from "../lib/mail-ai.js";
import { quoteFound, resolveDate, resolveTime } from "../lib/mail-dates.js";
import { type IsoDate, todayIn } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { ActivityService, Change } from "./activity.js";
import type { EventService } from "./events.js";
import type { TodoService } from "./todos.js";

interface Payload {
  title: string;
  date: IsoDate | null;
  time: string | null;
  quote: string;
  /** Was das Modell vorgeschlagen hat (frist/termin ohne sicheres Datum werden zum Todo) */
  asked: RawProposal["kind"];
  result?: { logId: string | null; todoId?: string; eventId?: string };
}

const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const day = (d: IsoDate) =>
  `${WD[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Text der Karte, im Code gebaut (Titel ist fremder Text, aber gekürzt und einzeilig) */
function label(kind: MailProposal["kind"], p: Payload): string {
  if (kind === "frist" && p.date)
    return `Frist „${p.title}“ bis ${day(p.date)}: Todo und ganztägigen Termin eintragen?`;
  if (kind === "termin" && p.date)
    return `Termin „${p.title}“ am ${day(p.date)}${p.time ? `, ${p.time}` : ""} eintragen?`;
  if (p.asked !== "todo") return `Todo „${p.title}“ anlegen? (Datum nicht sicher erkannt)`;
  return `Todo „${p.title}“${p.date ? ` (fällig ${day(p.date)})` : ""} anlegen?`;
}

type Row = typeof mailProposals.$inferSelect;

const toApi = (r: Row): MailProposal => {
  const p = r.payload as Payload;
  return {
    id: r.id,
    mailId: r.mailId,
    kind: r.kind as MailProposal["kind"],
    title: p.title,
    date: p.date,
    time: p.time,
    quote: p.quote,
    label: r.label,
    status: r.status,
    result: p.result ?? null,
  };
};

/** Vorschläge aus Mails (Frist, Termin, Todo): Datum nur aus geprüftem Zitat, „Ja“ über die vorhandenen Dienste */
export class MailProposalService {
  constructor(
    private readonly db: Db,
    private readonly todos: TodoService,
    private readonly events: EventService,
    private readonly timeZone: string,
  ) {}

  /** Vorschläge des Modells prüfen und speichern (ersetzt offene der Mail) */
  replaceFor(
    mailId: string,
    raw: RawProposal[],
    mail: { date: string },
    source: string,
  ): MailProposal[] {
    const ref = todayIn(this.timeZone, new Date(mail.date));
    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const r of raw.slice(0, 3)) {
      const ok = r.quote && quoteFound(r.quote, source);
      const date = ok ? resolveDate(r.quote, ref) : null;
      const time = ok && r.kind === "termin" ? resolveTime(r.quote) : null;
      const kind: MailProposal["kind"] = r.kind !== "todo" && !date ? "todo" : r.kind;
      const key = `${kind}:${r.title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const payload: Payload = {
        title: r.title,
        date,
        time,
        quote: ok ? r.quote : "",
        asked: r.kind,
      };
      rows.push({
        id: newId(),
        mailId,
        kind,
        label: label(kind, payload),
        payload,
        status: "offen",
        createdAt: new Date().toISOString(),
      });
    }
    inTx(this.db, () => {
      this.db
        .delete(mailProposals)
        .where(and(eq(mailProposals.mailId, mailId), eq(mailProposals.status, "offen")))
        .run();
      for (const r of rows) this.db.insert(mailProposals).values(r).run();
    });
    return rows.map(toApi);
  }

  forMail(mailId: string): MailProposal[] {
    return this.db
      .select()
      .from(mailProposals)
      .where(eq(mailProposals.mailId, mailId))
      .orderBy(mailProposals.createdAt)
      .all()
      .map(toApi);
  }

  /** Offene Vorschläge mit Absender und Betreff der Mail (für „Aktuell“ und den Mails-Reiter) */
  open(): (MailProposal & { from: string; subject: string })[] {
    return this.db
      .select({ p: mailProposals, from: mails.from, subject: mails.subject })
      .from(mailProposals)
      .innerJoin(mails, eq(mails.id, mailProposals.mailId))
      .where(eq(mailProposals.status, "offen"))
      .orderBy(desc(mails.date))
      .limit(20)
      .all()
      .map((r) => ({ ...toApi(r.p), from: r.from, subject: r.subject }));
  }

  private row(id: string): Row {
    const r = this.db.select().from(mailProposals).where(eq(mailProposals.id, id)).get();
    if (!r) throw new AppError(404, "Diesen Vorschlag gibt es nicht mehr.");
    return r;
  }

  /** Ja: anlegen über Todos/Termine (mit Change[], rückgängig in der Aktivität). Zweites Ja ändert nichts. */
  accept(id: string, activity: ActivityService): MailProposal {
    const r = this.row(id);
    if (r.status === "ja") return toApi(r);
    if (r.status === "nein") throw new AppError(409, "Der Vorschlag wurde schon abgelehnt.");
    const p = r.payload as Payload;
    const notes = "Aus einer Mail (Büro › Mails).";
    const changes: Change[] = [];
    const result: NonNullable<Payload["result"]> = { logId: null };
    inTx(this.db, () => {
      if (r.kind === "frist" && p.date) {
        const t = this.todos.create({ title: p.title, dueDate: p.date, notes }, "mail");
        const e = this.events.create(
          { title: `Frist: ${p.title}`, startDate: p.date, allDay: true, notes },
          "mail",
        );
        changes.push(...t.changes, ...e.changes);
        result.todoId = t.todo.id;
        result.eventId = e.event.id;
      } else if (r.kind === "termin" && p.date) {
        const e = this.events.create(
          {
            title: p.title,
            startDate: p.date,
            allDay: !p.time,
            ...(p.time ? { startTime: p.time } : {}),
            notes,
          },
          "mail",
        );
        changes.push(...e.changes);
        result.eventId = e.event.id;
      } else {
        const t = this.todos.create({ title: p.title, dueDate: p.date, notes }, "mail");
        changes.push(...t.changes);
        result.todoId = t.todo.id;
      }
      result.logId = activity.record({
        tool: "mail_vorschlag",
        category: "intern",
        input: { mailId: r.mailId, art: r.kind, titel: p.title, datum: p.date },
        approval: "bestaetigt",
        summary:
          r.kind === "frist"
            ? `Frist aus Mail übernommen: ${p.title} (Todo und Termin)`
            : r.kind === "termin"
              ? `Termin aus Mail eingetragen: ${p.title}`
              : `Todo aus Mail angelegt: ${p.title}`,
        changes,
      });
      this.db
        .update(mailProposals)
        .set({ status: "ja", payload: { ...p, result } })
        .where(eq(mailProposals.id, id))
        .run();
    });
    return toApi(this.row(id));
  }

  decline(id: string): MailProposal {
    const r = this.row(id);
    if (r.status === "ja") throw new AppError(409, "Der Vorschlag ist schon eingetragen.");
    this.db.update(mailProposals).set({ status: "nein" }).where(eq(mailProposals.id, id)).run();
    return toApi(this.row(id));
  }
}
