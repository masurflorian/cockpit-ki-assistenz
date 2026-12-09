import type { Contract, ContractInput, ContractPatch } from "@cockpit/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { contracts } from "../db/schema.js";
import { notFound } from "../lib/errors.js";
import { addDays, addMonths, type IsoDate, nowIso, todayIn } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";
import type { EventService } from "./events.js";
import type { TodoService } from "./todos.js";

type Row = typeof contracts.$inferSelect;

const monthly = (r: Row): number | null => {
  if (r.costCents == null) return null;
  if (r.costInterval === "monat") return r.costCents;
  if (r.costInterval === "jahr") return Math.round(r.costCents / 12);
  return null;
};

const toDto = (r: Row, today: IsoDate): Contract => ({
  id: r.id,
  documentId: r.documentId,
  provider: r.provider,
  title: r.title,
  contractNumber: r.contractNumber,
  costCents: r.costCents,
  costInterval: r.costInterval as Contract["costInterval"],
  startDate: r.startDate,
  termMonths: r.termMonths,
  noticeValue: r.noticeValue,
  noticeUnit: r.noticeUnit as Contract["noticeUnit"],
  renewMonths: r.renewMonths,
  cancelByFixed: r.cancelByFixed,
  notes: r.notes,
  status: r.status as Contract["status"],
  endsOn: r.endsOn,
  cancelBy: r.cancelBy,
  cancelByComputed: r.cancelByComputed,
  monthlyCents: monthly(r),
  todoId: r.todoId,
  eventId: r.eventId,
  missedCancelBy: r.status === "laeuft" && !r.deletedAt ? missedDeadline(r, today) : null,
  createdAt: r.createdAt,
});

interface Deadline {
  endsOn: IsoDate | null;
  cancelBy: IsoDate | null;
  computed: boolean;
}

/**
 * Bestimmt Laufzeitende und letzten Kündigungstag. Nur aus bestätigten Angaben: fehlt etwas, bleibt das
 * Ergebnis leer (nie geraten). Eine von Tom genannte feste Frist hat Vorrang. Verlängert sich der Vertrag,
 * wird die nächste Frist gesucht, die noch nicht vorbei ist.
 */
type DeadlineInput = Pick<
  Row,
  "startDate" | "termMonths" | "noticeValue" | "noticeUnit" | "renewMonths" | "cancelByFixed"
>;

/** Alle Laufzeiten bis zur ersten, deren Frist nicht vorbei ist (die letzte ist die aktuelle). */
function periods(c: DeadlineInput, today: IsoDate): { endsOn: IsoDate; cancelBy: IsoDate }[] {
  if (!c.startDate || !c.termMonths || c.noticeValue == null || !c.noticeUnit) return [];
  const { startDate, termMonths, noticeValue: nv, noticeUnit: unit } = c;
  const renew = c.renewMonths ?? 0;
  const period = (n: number) => {
    const endsOn = addDays(addMonths(startDate, termMonths + n * renew), -1);
    const cancelBy =
      unit === "monate"
        ? addMonths(endsOn, -nv)
        : addDays(endsOn, unit === "wochen" ? -7 * nv : -nv);
    return { endsOn, cancelBy };
  };
  const out = [period(0)];
  while ((out.at(-1) as { cancelBy: IsoDate }).cancelBy < today && renew > 0 && out.length < 600) {
    out.push(period(out.length));
  }
  return out;
}

export function computeDeadline(c: DeadlineInput, today: IsoDate): Deadline {
  if (c.cancelByFixed) return { endsOn: null, cancelBy: c.cancelByFixed, computed: false };
  const current = periods(c, today).at(-1);
  if (!current) return { endsOn: null, cancelBy: null, computed: false };
  return { ...current, computed: true };
}

/**
 * Die zuletzt verstrichene Frist eines Vertrags, der sich verlängert hat (sonst null). Gespeichert ist immer nur
 * die nächste Frist; die verpasste wird für die Anzeige „Frist verpasst“ jedes Mal neu berechnet.
 */
export function missedDeadline(c: DeadlineInput, today: IsoDate): IsoDate | null {
  if (c.cancelByFixed || !c.renewMonths) return null;
  const all = periods(c, today);
  return all.length > 1 ? (all.at(-2) as { cancelBy: IsoDate }).cancelBy : null;
}

export class ContractService {
  constructor(
    private readonly db: Db,
    private readonly todos: TodoService,
    private readonly events: EventService,
    private readonly timeZone: string,
  ) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Row;
      this.db
        .insert(contracts)
        .values(r)
        .onConflictDoUpdate({ target: contracts.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(contracts).where(eq(contracts.id, id)).run();
    },
  };

  private row(id: string): Row | undefined {
    return this.db.select().from(contracts).where(eq(contracts.id, id)).get();
  }

  private live(id: string): Row {
    const r = this.row(id);
    if (!r || r.deletedAt) throw notFound("Vertrag");
    return r;
  }

  private today(): IsoDate {
    return todayIn(this.timeZone);
  }

  get(id: string): Contract {
    return toDto(this.live(id), this.today());
  }

  /** Nach Frist sortiert (ohne Frist am Ende). */
  list(opts: { status?: string } = {}): Contract[] {
    const rows = this.db
      .select()
      .from(contracts)
      .where(
        and(
          isNull(contracts.deletedAt),
          opts.status ? eq(contracts.status, opts.status) : undefined,
        ),
      )
      .orderBy(asc(contracts.provider))
      .all();
    return rows
      .sort((a, b) => (a.cancelBy ?? "9999").localeCompare(b.cancelBy ?? "9999"))
      .map((r) => toDto(r, this.today()));
  }

  create(input: ContractInput): { contract: Contract; changes: Change[] } {
    return inTx(this.db, () => {
      const now = nowIso();
      const id = newId();
      const base = {
        id,
        documentId: input.documentId ?? null,
        provider: input.provider.trim(),
        title: input.title?.trim() || null,
        contractNumber: input.contractNumber?.trim() || null,
        costCents: input.costCents ?? null,
        costInterval: input.costInterval ?? null,
        startDate: input.startDate ?? null,
        termMonths: input.termMonths ?? null,
        noticeValue: input.noticeValue ?? null,
        noticeUnit: input.noticeUnit ?? null,
        renewMonths: input.renewMonths ?? null,
        cancelByFixed: input.cancelByFixed ?? null,
        notes: input.notes?.trim() || null,
        status: "laeuft",
        endsOn: null,
        cancelBy: null,
        cancelByComputed: false,
        todoId: null,
        eventId: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      } satisfies Row;
      this.db.insert(contracts).values(base).run();
      const changes: Change[] = [];
      this.settle(id, changes);
      const after = this.row(id) as Row;
      changes.unshift({ entityType: "contract", entityId: id, before: null, after });
      return { contract: toDto(after, this.today()), changes };
    });
  }

  update(id: string, patch: ContractPatch): { contract: Contract; changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.live(id);
      const set: Partial<Row> = { updatedAt: nowIso() };
      const text = (v: string | null | undefined) => (v == null ? null : v.trim() || null);
      if (patch.documentId !== undefined) set.documentId = patch.documentId ?? null;
      if (patch.provider !== undefined) set.provider = patch.provider.trim();
      if (patch.title !== undefined) set.title = text(patch.title);
      if (patch.contractNumber !== undefined) set.contractNumber = text(patch.contractNumber);
      if (patch.costCents !== undefined) set.costCents = patch.costCents ?? null;
      if (patch.costInterval !== undefined) set.costInterval = patch.costInterval ?? null;
      if (patch.startDate !== undefined) set.startDate = patch.startDate ?? null;
      if (patch.termMonths !== undefined) set.termMonths = patch.termMonths ?? null;
      if (patch.noticeValue !== undefined) set.noticeValue = patch.noticeValue ?? null;
      if (patch.noticeUnit !== undefined) set.noticeUnit = patch.noticeUnit ?? null;
      if (patch.renewMonths !== undefined) set.renewMonths = patch.renewMonths ?? null;
      if (patch.cancelByFixed !== undefined) set.cancelByFixed = patch.cancelByFixed ?? null;
      if (patch.notes !== undefined) set.notes = text(patch.notes);
      if (patch.status !== undefined) set.status = patch.status;
      this.db.update(contracts).set(set).where(eq(contracts.id, id)).run();
      const changes: Change[] = [];
      this.settle(id, changes);
      const after = this.row(id) as Row;
      changes.unshift({ entityType: "contract", entityId: id, before, after });
      return { contract: toDto(after, this.today()), changes };
    });
  }

  /**
   * „Erinnerung für nächstes Jahr“ nach einer verpassten Frist: Todo und Termin für die nächste Frist sicherstellen.
   * Mehrfaches Auslösen legt nichts doppelt an (es gibt je Vertrag höchstens ein Todo und einen Termin).
   */
  remindNext(id: string): { contract: Contract; changes: Change[] } {
    return inTx(this.db, () => {
      this.live(id);
      const changes: Change[] = [];
      this.settle(id, changes);
      return { contract: toDto(this.row(id) as Row, this.today()), changes };
    });
  }

  /**
   * Nach einer verstrichenen Frist springt ein sich verlängernder Vertrag auf die nächste Frist. Gespeichert wird
   * die Frist aber nur beim Ändern; die Pflege (stündlich) zieht deshalb Frist, Todo und Termin nach.
   */
  refreshDue(): number {
    const today = this.today();
    let n = 0;
    const rows = this.db
      .select()
      .from(contracts)
      .where(and(isNull(contracts.deletedAt), eq(contracts.status, "laeuft")))
      .all();
    for (const r of rows) {
      if (computeDeadline(r, today).cancelBy === r.cancelBy) continue;
      inTx(this.db, () => this.settle(r.id, []));
      n++;
    }
    return n;
  }

  /** In den Papierkorb; Todo und Termin zur Frist verschwinden mit. */
  remove(id: string): { changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.live(id);
      const now = nowIso();
      this.db
        .update(contracts)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(contracts.id, id))
        .run();
      const changes: Change[] = [];
      this.settle(id, changes);
      const after = this.row(id) as Row;
      changes.unshift({ entityType: "contract", entityId: id, before, after });
      return { changes };
    });
  }

  private todoUsable(todoId: string, cancelBy: IsoDate): boolean {
    try {
      const t = this.todos.get(todoId);
      return !t.doneAt || t.dueDate === cancelBy;
    } catch {
      return false; // gelöscht
    }
  }

  /**
   * Gleicht Fristen mit Todo und Termin ab: Läuft der Vertrag und steht eine künftige Frist fest, gibt es genau ein
   * offenes Todo und einen ganztägigen Termin (Quelle „vertrag“); sonst werden beide abgeschlossen bzw. entfernt.
   */
  private settle(id: string, changes: Change[]): void {
    const c = this.row(id) as Row;
    const today = todayIn(this.timeZone);
    const d = computeDeadline(c, today);
    const active =
      c.status === "laeuft" && !c.deletedAt && d.cancelBy != null && d.cancelBy >= today;
    const who = c.title ? `${c.provider} ${c.title}` : c.provider;
    const origin = d.computed ? "berechnet aus deinen Vertragsdaten" : "laut deiner Angabe";
    const notes = `Vertrag ${c.contractNumber ?? "ohne Nummer"}. Frist ${origin}.`;
    let todoId = c.todoId;
    let eventId = c.eventId;

    if (active && d.cancelBy) {
      const title = `Kündigen bis ${d.cancelBy.split("-").reverse().join(".")}: ${who}`;
      const eventTitle = `Frist: Kündigung ${who}`;
      // Ein erledigtes oder gelöschtes Todo einer früheren Frist ersetzt ein neues; dieselbe Frist bleibt erledigt
      if (todoId && !this.todoUsable(todoId, d.cancelBy)) todoId = null;
      if (todoId) {
        changes.push(...this.todos.update(todoId, { title, dueDate: d.cancelBy, notes }).changes);
      } else {
        const r = this.todos.create({ title, dueDate: d.cancelBy, notes, priority: 2 }, "vertrag");
        todoId = r.todo.id;
        changes.push(...r.changes);
      }
      const when = { startDate: d.cancelBy, endDate: d.cancelBy, allDay: true, notes };
      if (eventId) {
        changes.push(...this.events.update(eventId, { title: eventTitle, ...when }, true).changes);
      } else {
        const r = this.events.create({ title: eventTitle, ...when }, "vertrag");
        eventId = r.event.id;
        changes.push(...r.changes);
      }
    } else {
      if (todoId) {
        try {
          changes.push(...this.todos.complete(todoId).changes);
        } catch {
          /* schon erledigt oder gelöscht */
        }
        todoId = null;
      }
      if (eventId) {
        try {
          changes.push(...this.events.remove(eventId, true).changes);
        } catch {
          /* schon entfernt */
        }
        eventId = null;
      }
    }
    this.db
      .update(contracts)
      .set({
        endsOn: d.endsOn,
        cancelBy: d.cancelBy,
        cancelByComputed: d.computed,
        todoId,
        eventId,
      })
      .where(eq(contracts.id, id))
      .run();
  }
}
