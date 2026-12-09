import {
  type Recurrence,
  RecurrenceSchema,
  type Todo,
  type TodoCreate,
  type TodoPatch,
} from "@cockpit/shared";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { todos } from "../db/schema.js";
import { AppError, notFound } from "../lib/errors.js";
import { addDays, isIsoDate, nextOccurrence, nowIso, todayIn } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

type Row = typeof todos.$inferSelect;

function toDto(row: Row): Todo {
  let recurrence: Recurrence | null = null;
  if (row.recurrenceJson) {
    const parsed = RecurrenceSchema.safeParse(JSON.parse(row.recurrenceJson));
    recurrence = parsed.success ? parsed.data : null;
  }
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    dueDate: row.dueDate,
    priority: row.priority,
    recurrence,
    doneAt: row.doneAt,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function checkDate(date: string | null | undefined) {
  if (date && !isIsoDate(date)) throw new AppError(400, `Ungültiges Datum: ${date}`);
}

/** Ankertag merken, damit „jeden 31.“ nach Februar wieder auf den 31. springt. */
function withAnchor(r: Recurrence | null | undefined, due: string | null | undefined) {
  if (!r) return null;
  const anchorDay =
    r.anchorDay ??
    (due && (r.freq === "monthly" || r.freq === "yearly") ? Number(due.slice(8)) : undefined);
  return JSON.stringify({ ...r, ...(anchorDay ? { anchorDay } : {}) });
}

export interface TodoListOptions {
  done?: boolean;
  limit?: number;
}

export class TodoService {
  constructor(
    private readonly db: Db,
    private readonly timeZone: string,
  ) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Row;
      this.db.insert(todos).values(r).onConflictDoUpdate({ target: todos.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(todos).where(eq(todos.id, id)).run();
    },
  };

  private row(id: string): Row | undefined {
    return this.db.select().from(todos).where(eq(todos.id, id)).get();
  }

  private live(id: string): Row {
    const row = this.row(id);
    if (!row || row.deletedAt) throw notFound("Todo");
    return row;
  }

  get(id: string): Todo {
    return toDto(this.live(id));
  }

  list(opts: TodoListOptions = {}): Todo[] {
    const rows = this.db
      .select()
      .from(todos)
      .where(
        and(isNull(todos.deletedAt), opts.done ? isNotNull(todos.doneAt) : isNull(todos.doneAt)),
      )
      .orderBy(
        ...(opts.done
          ? [desc(todos.doneAt)]
          : [
              sql`${todos.dueDate} is null`,
              asc(todos.dueDate),
              desc(todos.priority),
              asc(todos.createdAt),
            ]),
      )
      .limit(opts.limit ?? 500)
      .all();
    return rows.map(toDto);
  }

  create(input: TodoCreate, source = "manuell"): { todo: Todo; changes: Change[] } {
    checkDate(input.dueDate);
    const now = nowIso();
    const row: Row = {
      id: newId(),
      title: input.title,
      notes: input.notes ?? null,
      dueDate: input.dueDate ?? null,
      priority: input.priority ?? 0,
      recurrenceJson: withAnchor(input.recurrence, input.dueDate),
      doneAt: null,
      source,
      spawnedFromId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.db.insert(todos).values(row).run();
    const after = this.row(row.id) as Row;
    return {
      todo: toDto(after),
      changes: [{ entityType: "todo", entityId: row.id, before: null, after }],
    };
  }

  update(id: string, patch: TodoPatch): { todo: Todo; changes: Change[] } {
    checkDate(patch.dueDate);
    return inTx(this.db, () => {
      const before = this.live(id);
      const dueDate = patch.dueDate === undefined ? before.dueDate : patch.dueDate;
      const set: Partial<Row> = { updatedAt: nowIso() };
      if (patch.title !== undefined) set.title = patch.title;
      if (patch.notes !== undefined) set.notes = patch.notes;
      if (patch.dueDate !== undefined) set.dueDate = patch.dueDate;
      if (patch.priority !== undefined) set.priority = patch.priority;
      if (patch.recurrence !== undefined)
        set.recurrenceJson = withAnchor(patch.recurrence, dueDate);
      this.db.update(todos).set(set).where(eq(todos.id, id)).run();
      const after = this.row(id) as Row;
      return { todo: toDto(after), changes: [{ entityType: "todo", entityId: id, before, after }] };
    });
  }

  /** Erledigen. Bei Wiederholung entsteht die nächste Aufgabe, gerechnet ab dem Fälligkeitsdatum. */
  complete(id: string): { todo: Todo; next: Todo | null; changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.live(id);
      if (before.doneAt) return { todo: toDto(before), next: null, changes: [] };
      const now = nowIso();
      this.db.update(todos).set({ doneAt: now, updatedAt: now }).where(eq(todos.id, id)).run();
      const after = this.row(id) as Row;
      const changes: Change[] = [{ entityType: "todo", entityId: id, before, after }];

      let next: Todo | null = null;
      const recurrence = toDto(before).recurrence;
      if (recurrence) {
        const base = before.dueDate ?? todayIn(this.timeZone);
        const nextRow: Row = {
          ...before,
          id: newId(),
          dueDate: nextOccurrence(base, recurrence),
          doneAt: null,
          spawnedFromId: id,
          createdAt: now,
          updatedAt: now,
        };
        this.db.insert(todos).values(nextRow).run();
        const created = this.row(nextRow.id) as Row;
        changes.push({ entityType: "todo", entityId: created.id, before: null, after: created });
        next = toDto(created);
      }
      return { todo: toDto(after), next, changes };
    });
  }

  reopen(id: string): { todo: Todo; changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.live(id);
      this.db
        .update(todos)
        .set({ doneAt: null, updatedAt: nowIso() })
        .where(eq(todos.id, id))
        .run();
      const after = this.row(id) as Row;
      const changes: Change[] = [{ entityType: "todo", entityId: id, before, after }];
      // Versehentlich abgehakt: die dabei entstandene, unberührte Folgeaufgabe wieder entfernen
      if (before.doneAt && before.recurrenceJson) {
        const spawned = this.db
          .select()
          .from(todos)
          .where(and(eq(todos.spawnedFromId, id), isNull(todos.deletedAt), isNull(todos.doneAt)))
          .all()
          .filter((t) => t.updatedAt === t.createdAt);
        for (const t of spawned) changes.push(...this.remove(t.id).changes);
      }
      return { todo: toDto(after), changes };
    });
  }

  remove(id: string): { changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.live(id);
      const now = nowIso();
      this.db.update(todos).set({ deletedAt: now, updatedAt: now }).where(eq(todos.id, id)).run();
      const after = this.row(id) as Row;
      return { changes: [{ entityType: "todo", entityId: id, before, after }] };
    });
  }

  /** Offene Aufgaben, die in den nächsten `days` Tagen fällig werden (nach heute, ohne heute). */
  upcoming(date: string, days: number): Todo[] {
    const last = addDays(date, days);
    return this.list().filter((t) => t.dueDate && t.dueDate > date && t.dueDate <= last);
  }

  /** Offene Aufgaben bis einschließlich Datum, aufgeteilt in überfällig/heute. */
  dueUntil(date: string): { overdue: Todo[]; today: Todo[] } {
    const open = this.list().filter((t) => t.dueDate && t.dueDate <= date);
    return {
      overdue: open.filter((t) => (t.dueDate as string) < date),
      today: open.filter((t) => t.dueDate === date),
    };
  }
}
