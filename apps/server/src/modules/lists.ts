import { asc, eq, max } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { listItems, lists } from "../db/schema.js";
import { notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

export type List = typeof lists.$inferSelect;
export type ListItem = typeof listItems.$inferSelect;
export type ListWithCounts = List & { open: number; done: number };

const norm = (s: string) => s.trim().toLocaleLowerCase("de");

/** Eigene Listen mit Einträgen zum Abhaken. Jede Änderung liefert `Change[]` für Rückgängig. */
export class ListService {
  constructor(private readonly db: Db) {}

  readonly listAdapter: EntityAdapter = {
    get: (id) => this.listRow(id),
    put: (row) => {
      const r = row as List;
      this.db.insert(lists).values(r).onConflictDoUpdate({ target: lists.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(lists).where(eq(lists.id, id)).run();
    },
  };

  readonly itemAdapter: EntityAdapter = {
    get: (id) => this.itemRow(id),
    put: (row) => {
      const r = row as ListItem;
      this.db
        .insert(listItems)
        .values(r)
        .onConflictDoUpdate({ target: listItems.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(listItems).where(eq(listItems.id, id)).run();
    },
  };

  private listRow(id: string) {
    return this.db.select().from(lists).where(eq(lists.id, id)).get();
  }

  private itemRow(id: string) {
    return this.db.select().from(listItems).where(eq(listItems.id, id)).get();
  }

  get(id: string): List {
    const r = this.listRow(id);
    if (!r) throw notFound("Liste");
    return r;
  }

  getItem(id: string): ListItem {
    const r = this.itemRow(id);
    if (!r) throw notFound("Eintrag");
    return r;
  }

  all(): ListWithCounts[] {
    const items = this.db.select().from(listItems).all();
    return this.db
      .select()
      .from(lists)
      .orderBy(asc(lists.position))
      .all()
      .map((l) => {
        const mine = items.filter((i) => i.listId === l.id);
        return {
          ...l,
          open: mine.filter((i) => !i.doneAt).length,
          done: mine.filter((i) => i.doneAt).length,
        };
      });
  }

  /** Liste per Name finden (Groß-/Kleinschreibung egal) */
  findByName(name: string): List | undefined {
    return this.db
      .select()
      .from(lists)
      .all()
      .find((l) => norm(l.name) === norm(name));
  }

  /** Einträge: offene zuerst, in ihrer Reihenfolge */
  items(listId: string): ListItem[] {
    this.get(listId);
    return this.db
      .select()
      .from(listItems)
      .where(eq(listItems.listId, listId))
      .orderBy(asc(listItems.position))
      .all()
      .sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)));
  }

  create(name: string, items: string[] = []): { list: List; changes: Change[] } {
    return inTx(this.db, () => {
      const now = nowIso();
      const id = newId();
      const position =
        (this.db
          .select({ m: max(lists.position) })
          .from(lists)
          .get()?.m ?? -1) + 1;
      this.db
        .insert(lists)
        .values({ id, name: name.trim(), position, createdAt: now, updatedAt: now })
        .run();
      const list = this.get(id);
      const changes: Change[] = [{ entityType: "list", entityId: id, before: null, after: list }];
      if (items.length > 0) changes.push(...this.addItems(id, items).changes);
      return { list, changes };
    });
  }

  rename(id: string, name: string): { list: List; changes: Change[] } {
    const before = this.get(id);
    this.db
      .update(lists)
      .set({ name: name.trim(), updatedAt: nowIso() })
      .where(eq(lists.id, id))
      .run();
    const list = this.get(id);
    return { list, changes: [{ entityType: "list", entityId: id, before, after: list }] };
  }

  /** Löscht die Liste samt Einträgen (Rückgängig stellt alles wieder her). */
  remove(id: string): { changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.get(id);
      const changes: Change[] = this.db
        .select()
        .from(listItems)
        .where(eq(listItems.listId, id))
        .all()
        .map((i) => ({ entityType: "list_item" as const, entityId: i.id, before: i, after: null }));
      this.db.delete(listItems).where(eq(listItems.listId, id)).run();
      this.db.delete(lists).where(eq(lists.id, id)).run();
      changes.push({ entityType: "list", entityId: id, before, after: null });
      return { changes };
    });
  }

  addItems(listId: string, texts: string[]): { items: ListItem[]; changes: Change[] } {
    return inTx(this.db, () => {
      this.get(listId);
      let position =
        (this.db
          .select({ m: max(listItems.position) })
          .from(listItems)
          .where(eq(listItems.listId, listId))
          .get()?.m ?? -1) + 1;
      const created: ListItem[] = [];
      for (const t of texts.map((x) => x.trim()).filter(Boolean)) {
        const now = nowIso();
        const id = newId();
        this.db
          .insert(listItems)
          .values({ id, listId, text: t, position: position++, createdAt: now, updatedAt: now })
          .run();
        created.push(this.getItem(id));
      }
      return {
        items: created,
        changes: created.map((i) => ({
          entityType: "list_item" as const,
          entityId: i.id,
          before: null,
          after: i,
        })),
      };
    });
  }

  setDone(itemId: string, done: boolean): { item: ListItem; changes: Change[] } {
    const before = this.getItem(itemId);
    if (Boolean(before.doneAt) === done) return { item: before, changes: [] };
    const now = nowIso();
    this.db
      .update(listItems)
      .set({ doneAt: done ? now : null, updatedAt: now })
      .where(eq(listItems.id, itemId))
      .run();
    const item = this.getItem(itemId);
    return { item, changes: [{ entityType: "list_item", entityId: itemId, before, after: item }] };
  }

  updateItem(itemId: string, text: string): { item: ListItem; changes: Change[] } {
    const before = this.getItem(itemId);
    this.db
      .update(listItems)
      .set({ text: text.trim(), updatedAt: nowIso() })
      .where(eq(listItems.id, itemId))
      .run();
    const item = this.getItem(itemId);
    return { item, changes: [{ entityType: "list_item", entityId: itemId, before, after: item }] };
  }

  /** Alle abgehakten Einträge einer Liste löschen */
  clearDone(listId: string): { changes: Change[] } {
    return inTx(this.db, () => ({
      changes: this.items(listId)
        .filter((i) => i.doneAt)
        .flatMap((i) => this.removeItem(i.id).changes),
    }));
  }

  removeItem(itemId: string): { changes: Change[] } {
    const before = this.getItem(itemId);
    this.db.delete(listItems).where(eq(listItems.id, itemId)).run();
    return { changes: [{ entityType: "list_item", entityId: itemId, before, after: null }] };
  }
}
