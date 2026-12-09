import {
  SHOPPING_SECTIONS,
  type ShoppingAdd,
  type ShoppingItem,
  type ShoppingSection,
} from "@cockpit/shared";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { shoppingItems } from "../db/schema.js";
import { AppError, notFound } from "../lib/errors.js";
import { addQuantities } from "../lib/ingredients.js";
import { guessSectionByWord } from "../lib/shopping-sections.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

type Row = typeof shoppingItems.$inferSelect;

const toDto = (r: Row): ShoppingItem => ({
  id: r.id,
  name: r.name,
  section: r.section,
  quantity: r.quantity,
  checkedAt: r.checkedAt,
  createdAt: r.createdAt,
});

const sectionOrder = (s: string) => {
  const i = SHOPPING_SECTIONS.indexOf(s as ShoppingSection);
  return i === -1 ? SHOPPING_SECTIONS.length : i;
};

const norm = (name: string) => name.trim().toLocaleLowerCase("de");

/** So lange bleibt ein abgehakter Artikel sichtbar */
export const CHECKED_VISIBLE_MS = 60 * 60 * 1000;

export class ShoppingService {
  constructor(private readonly db: Db) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Row;
      this.db
        .insert(shoppingItems)
        .values(r)
        .onConflictDoUpdate({ target: shoppingItems.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(shoppingItems).where(eq(shoppingItems.id, id)).run();
    },
  };

  private row(id: string) {
    return this.db.select().from(shoppingItems).where(eq(shoppingItems.id, id)).get();
  }

  private active(): Row[] {
    return this.db
      .select()
      .from(shoppingItems)
      .where(isNull(shoppingItems.clearedAt))
      .orderBy(asc(shoppingItems.createdAt))
      .all();
  }

  /**
   * Aktuelle Liste: nach Supermarkt-Bereich sortiert, abgehakte ans Ende. Abgehaktes verschwindet eine Stunde
   * nach dem Abhaken von selbst (bleibt aber als Historie für „Oft gekauft“ und bis zum Leeren in der Datenbank).
   */
  list(now: Date = new Date()): ShoppingItem[] {
    const cutoff = new Date(now.getTime() - CHECKED_VISIBLE_MS).toISOString();
    return this.active()
      .filter((r) => !r.checkedAt || r.checkedAt > cutoff)
      .sort(
        (a, b) =>
          Number(Boolean(a.checkedAt)) - Number(Boolean(b.checkedAt)) ||
          sectionOrder(a.section) - sectionOrder(b.section),
      )
      .map(toDto);
  }

  openCount(): number {
    return this.active().filter((r) => !r.checkedAt).length;
  }

  /** Fügt Artikel hinzu. Steht ein Artikel schon offen auf der Liste, wird nur die Menge aktualisiert. */
  add(items: ShoppingAdd[]): { items: ShoppingItem[]; changes: Change[] } {
    return inTx(this.db, () => {
      const changes: Change[] = [];
      const result: ShoppingItem[] = [];
      for (const item of items) {
        const existing = this.active().find(
          (r) => !r.checkedAt && norm(r.name) === norm(item.name),
        );
        if (existing) {
          if (item.quantity && item.quantity !== existing.quantity) {
            this.db
              .update(shoppingItems)
              .set({ quantity: item.quantity, updatedAt: nowIso() })
              .where(eq(shoppingItems.id, existing.id))
              .run();
            const after = this.row(existing.id) as Row;
            changes.push({
              entityType: "shopping_item",
              entityId: existing.id,
              before: existing,
              after,
            });
            result.push(toDto(after));
          } else {
            result.push(toDto(existing));
          }
          continue;
        }
        const now = nowIso();
        const id = newId();
        this.db
          .insert(shoppingItems)
          .values({
            id,
            name: item.name.trim(),
            section: item.section ?? this.guessSection(item.name),
            quantity: item.quantity ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        const after = this.row(id) as Row;
        changes.push({ entityType: "shopping_item", entityId: id, before: null, after });
        result.push(toDto(after));
      }
      return { items: result, changes };
    });
  }

  /** Bereich aus der Historie übernehmen, sonst „Sonstiges“. */
  private guessSection(name: string): string {
    const prev = this.db
      .select({ section: shoppingItems.section })
      .from(shoppingItems)
      .where(sql`lower(${shoppingItems.name}) = ${norm(name)}`)
      .orderBy(sql`${shoppingItems.createdAt} desc`)
      .get();
    return prev?.section ?? guessSectionByWord(name) ?? "Sonstiges";
  }

  /** Steht ein gleicher, noch nicht abgehakter Artikel auf der Liste? Liefert seine Menge. */
  onList(name: string): { quantity: string | null } | null {
    const e = this.active().find((r) => !r.checkedAt && norm(r.name) === norm(name));
    return e ? { quantity: e.quantity } : null;
  }

  /**
   * Artikel aus Rezepten hinzufügen, ohne etwas zu überschreiben: Mengen mit gleicher Einheit werden addiert
   * („200 g Mehl“ + „100 g Mehl“ = „300 g“). Passt die Einheit nicht oder lässt sich eine Menge nicht lesen,
   * kommt eine eigene Zeile dazu. Steht der Artikel schon da und der neue hat keine Menge, bleibt alles wie es ist.
   */
  addMerged(items: ShoppingAdd[]): {
    items: ShoppingItem[];
    changes: Change[];
    merged: number;
    added: number;
  } {
    return inTx(this.db, () => {
      const changes: Change[] = [];
      const result: ShoppingItem[] = [];
      let merged = 0;
      let added = 0;
      const insert = (item: ShoppingAdd) => {
        const now = nowIso();
        const id = newId();
        this.db
          .insert(shoppingItems)
          .values({
            id,
            name: item.name.trim(),
            section: item.section ?? this.guessSection(item.name),
            quantity: item.quantity ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        const after = this.row(id) as Row;
        changes.push({ entityType: "shopping_item", entityId: id, before: null, after });
        result.push(toDto(after));
        added++;
      };
      for (const item of items) {
        const existing = this.active().find(
          (r) => !r.checkedAt && norm(r.name) === norm(item.name),
        );
        if (!existing) {
          insert(item);
          continue;
        }
        if (!item.quantity) {
          result.push(toDto(existing));
          merged++;
          continue;
        }
        const next = existing.quantity
          ? addQuantities(existing.quantity, item.quantity)
          : item.quantity;
        if (next === null) {
          insert(item);
          continue;
        }
        this.db
          .update(shoppingItems)
          .set({ quantity: next, updatedAt: nowIso() })
          .where(eq(shoppingItems.id, existing.id))
          .run();
        const after = this.row(existing.id) as Row;
        changes.push({
          entityType: "shopping_item",
          entityId: existing.id,
          before: existing,
          after,
        });
        result.push(toDto(after));
        merged++;
      }
      return { items: result, changes, merged, added };
    });
  }

  setChecked(id: string, checked: boolean): { item: ShoppingItem; changes: Change[] } {
    return inTx(this.db, () => {
      const before = this.row(id);
      if (!before || before.clearedAt) throw notFound("Artikel");
      const now = nowIso();
      this.db
        .update(shoppingItems)
        .set({ checkedAt: checked ? (before.checkedAt ?? now) : null, updatedAt: now })
        .where(eq(shoppingItems.id, id))
        .run();
      const after = this.row(id) as Row;
      return {
        item: toDto(after),
        changes: [{ entityType: "shopping_item", entityId: id, before, after }],
      };
    });
  }

  /** Zeitpunkte, an denen Artikel abgehakt wurden (auch bereits entfernte), z. B. für den Wochenrückblick. */
  checkedTimestamps(): string[] {
    return this.db
      .select({ at: shoppingItems.checkedAt })
      .from(shoppingItems)
      .where(isNotNull(shoppingItems.checkedAt))
      .all()
      .map((r) => r.at as string);
  }

  /** Name, Menge oder Bereich eines Artikels ändern (direkte Bedienung, nicht im KI-Protokoll). */
  update(
    id: string,
    patch: { name?: string; quantity?: string | null; section?: string },
  ): { item: ShoppingItem } {
    return inTx(this.db, () => {
      const before = this.row(id);
      if (!before || before.clearedAt) throw notFound("Artikel");
      const name = patch.name?.trim();
      if (patch.name !== undefined && !name) throw new AppError(400, "Name darf nicht leer sein");
      const quantity = patch.quantity === undefined ? undefined : patch.quantity?.trim() || null;
      this.db
        .update(shoppingItems)
        .set({
          ...(name ? { name } : {}),
          ...(quantity !== undefined ? { quantity } : {}),
          ...(patch.section ? { section: patch.section } : {}),
          updatedAt: nowIso(),
        })
        .where(eq(shoppingItems.id, id))
        .run();
      return { item: toDto(this.row(id) as Row) };
    });
  }

  /** Abgehakte Artikel von der Liste nehmen (bleiben als Historie erhalten). */
  clearChecked(): { count: number; changes: Change[] } {
    return inTx(this.db, () => {
      const rows = this.db
        .select()
        .from(shoppingItems)
        .where(and(isNull(shoppingItems.clearedAt), isNotNull(shoppingItems.checkedAt)))
        .all();
      const now = nowIso();
      const changes: Change[] = [];
      for (const before of rows) {
        this.db
          .update(shoppingItems)
          .set({ clearedAt: now, updatedAt: now })
          .where(eq(shoppingItems.id, before.id))
          .run();
        changes.push({
          entityType: "shopping_item",
          entityId: before.id,
          before,
          after: this.row(before.id) as Row,
        });
      }
      return { count: rows.length, changes };
    });
  }

  /** Oft gekaufte Artikel, die gerade nicht auf der Liste stehen. */
  frequent(limit = 12): { name: string; section: string; count: number }[] {
    const onList = new Set(
      this.active()
        .filter((r) => !r.checkedAt)
        .map((r) => norm(r.name)),
    );
    const rows = this.db
      .select({
        name: sql<string>`min(${shoppingItems.name})`,
        key: sql<string>`lower(${shoppingItems.name})`,
        section: sql<string>`max(${shoppingItems.section})`,
        count: sql<number>`count(*)`,
      })
      .from(shoppingItems)
      .groupBy(sql`lower(${shoppingItems.name})`)
      .orderBy(sql`count(*) desc`)
      .limit(limit + onList.size)
      .all();
    return rows
      .filter((r) => !onList.has(r.key))
      .slice(0, limit)
      .map(({ name, section, count }) => ({ name, section, count }));
  }
}
