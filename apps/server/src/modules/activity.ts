import type { ActivityEntry } from "@cockpit/shared";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { toolLog, toolLogChanges } from "../db/schema.js";
import { conflict, notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";

export type EntityType =
  | "todo"
  | "shopping_item"
  | "knowledge_note"
  | "event"
  | "contract"
  | "list"
  | "list_item"
  | "note"
  | "recipe"
  | "meal"
  | "mail_sender"
  | "mail_archive"
  | "reminder";

/** Zustand eines Objekts vor und nach einer Aktion (null = existierte nicht). */
export interface Change {
  entityType: EntityType;
  entityId: string;
  before: object | null;
  after: object | null;
}

/** Wie ein Objekttyp gelesen, geschrieben und entfernt wird — für generisches Rückgängig. */
export interface EntityAdapter {
  get(id: string): object | undefined;
  put(row: object): void;
  remove(id: string): void;
  /** Nach dem Zurückschreiben, z. B. Suchindex neu aufbauen. */
  afterChange?(id: string): void;
}

export type ToolCategory =
  | "lesen"
  | "intern"
  | "struktur"
  | "destruktiv"
  | "aussenwirkung"
  | "geld";

export interface RecordInput {
  sessionId?: string | null;
  tool: string;
  category: ToolCategory;
  input: unknown;
  approval: string;
  summary: string;
  changes: Change[];
}

const same = (a: object | undefined | null, b: object | null) =>
  JSON.stringify(a ?? null) === JSON.stringify(b);

export class ActivityService {
  constructor(
    private readonly db: Db,
    private readonly adapters: Record<EntityType, EntityAdapter>,
  ) {}

  record(input: RecordInput): string {
    const id = newId();
    inTx(this.db, () => {
      this.db
        .insert(toolLog)
        .values({
          id,
          sessionId: input.sessionId ?? null,
          tool: input.tool,
          category: input.category,
          inputJson: JSON.stringify(input.input ?? null),
          approval: input.approval,
          summary: input.summary,
        })
        .run();
      for (const c of input.changes) {
        this.db
          .insert(toolLogChanges)
          .values({
            logId: id,
            entityType: c.entityType,
            entityId: c.entityId,
            beforeJson: c.before ? JSON.stringify(c.before) : null,
            afterJson: c.after ? JSON.stringify(c.after) : null,
          })
          .run();
      }
    });
    return id;
  }

  list(limit = 100): ActivityEntry[] {
    const logs = this.db.select().from(toolLog).orderBy(desc(toolLog.createdAt)).limit(limit).all();
    if (logs.length === 0) return [];
    const changes = this.db
      .select()
      .from(toolLogChanges)
      .where(
        inArray(
          toolLogChanges.logId,
          logs.map((l) => l.id),
        ),
      )
      .all();
    return logs.map((l) => {
      const own = changes.filter((c) => c.logId === l.id);
      return {
        id: l.id,
        tool: l.tool,
        category: l.category,
        summary: l.summary,
        approval: l.approval,
        createdAt: l.createdAt,
        undoneAt: l.undoneAt,
        undoable: own.length > 0 && this.canApply(own, l.undoneAt ? "redo" : "undo"),
      };
    });
  }

  /** Macht eine Aktion rückgängig — nur wenn die Objekte seitdem nicht verändert wurden. */
  undo(logId: string): void {
    this.apply(logId, "undo");
  }

  /** Stellt eine rückgängig gemachte Aktion wieder her. */
  redo(logId: string): void {
    this.apply(logId, "redo");
  }

  private changesOf(logId: string) {
    return this.db.select().from(toolLogChanges).where(eq(toolLogChanges.logId, logId)).all();
  }

  private canApply(changes: (typeof toolLogChanges.$inferSelect)[], dir: "undo" | "redo") {
    return changes.every((c) => {
      const expected = dir === "undo" ? c.afterJson : c.beforeJson;
      // Alte Protokolle (z. B. Feats vor dem Umbau) haben keinen Adapter mehr: nicht anwendbar
      const adapter = this.adapters[c.entityType as EntityType] as EntityAdapter | undefined;
      if (!adapter) return false;
      const current = adapter.get(c.entityId);
      return same(current, expected ? JSON.parse(expected) : null);
    });
  }

  private apply(logId: string, dir: "undo" | "redo") {
    const log = this.db.select().from(toolLog).where(eq(toolLog.id, logId)).get();
    if (!log) throw notFound("Aktion");
    if (dir === "undo" && log.undoneAt)
      throw conflict("Diese Aktion ist schon rückgängig gemacht.");
    if (dir === "redo" && !log.undoneAt)
      throw conflict("Diese Aktion ist nicht rückgängig gemacht.");
    const changes = this.changesOf(logId);
    if (changes.length === 0) throw conflict("Diese Aktion hat nichts verändert.");

    const touched: { type: EntityType; id: string }[] = [];
    inTx(this.db, () => {
      if (!this.canApply(changes, dir)) {
        throw conflict(
          "Das wurde inzwischen weiter verändert. Nur die jeweils letzte Änderung lässt sich zurücknehmen.",
        );
      }
      const ordered = dir === "undo" ? [...changes].reverse() : changes;
      for (const c of ordered) {
        const target = dir === "undo" ? c.beforeJson : c.afterJson;
        const type = c.entityType as EntityType;
        const adapter = this.adapters[type];
        if (target) adapter.put(JSON.parse(target));
        else adapter.remove(c.entityId);
        touched.push({ type, id: c.entityId });
      }
      this.db
        .update(toolLog)
        .set({ undoneAt: dir === "undo" ? nowIso() : null })
        .where(eq(toolLog.id, logId))
        .run();
    });
    for (const t of touched) this.adapters[t.type].afterChange?.(t.id);
  }

  /** Inhalte zu einem endgültig gelöschten Objekt aus dem Protokoll entfernen. */
  redactEntity(entityType: EntityType, entityId: string): void {
    inTx(this.db, () => {
      const rows = this.db
        .select({ logId: toolLogChanges.logId })
        .from(toolLogChanges)
        .where(
          and(eq(toolLogChanges.entityType, entityType), eq(toolLogChanges.entityId, entityId)),
        )
        .all();
      this.db
        .delete(toolLogChanges)
        .where(
          and(eq(toolLogChanges.entityType, entityType), eq(toolLogChanges.entityId, entityId)),
        )
        .run();
      const ids = [...new Set(rows.map((r) => r.logId))];
      if (ids.length > 0) {
        this.db
          .update(toolLog)
          .set({ inputJson: "null", summary: "[endgültig gelöscht]" })
          .where(inArray(toolLog.id, ids))
          .run();
      }
    });
  }

  /** Für Tests/Debugging: offene (nicht rückgängig gemachte) Aktionen. */
  openCount(): number {
    return this.db.select().from(toolLog).where(isNull(toolLog.undoneAt)).all().length;
  }
}
