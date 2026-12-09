import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { notes } from "../db/schema.js";
import { notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

export type Note = typeof notes.$inferSelect;

/** Sichtbare Notizen (Titel + Text). Das Gedächtnis von Frieda ist getrennt (`KnowledgeService`). */
export class NoteService {
  constructor(private readonly db: Db) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Note;
      this.db.insert(notes).values(r).onConflictDoUpdate({ target: notes.id, set: r }).run();
    },
    remove: (id) => {
      this.db.delete(notes).where(eq(notes.id, id)).run();
    },
  };

  private row(id: string) {
    return this.db.select().from(notes).where(eq(notes.id, id)).get();
  }

  get(id: string): Note {
    const r = this.row(id);
    if (!r) throw notFound("Notiz");
    return r;
  }

  /** Zuletzt geänderte zuerst */
  all(): Note[] {
    return this.db.select().from(notes).orderBy(desc(notes.updatedAt)).all();
  }

  create(title: string, body = ""): { note: Note; changes: Change[] } {
    const now = nowIso();
    const id = newId();
    this.db
      .insert(notes)
      .values({ id, title: title.trim(), body, createdAt: now, updatedAt: now })
      .run();
    const note = this.get(id);
    return { note, changes: [{ entityType: "note", entityId: id, before: null, after: note }] };
  }

  update(id: string, patch: { title?: string; body?: string }): { note: Note; changes: Change[] } {
    const before = this.get(id);
    this.db
      .update(notes)
      .set({
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        updatedAt: nowIso(),
      })
      .where(eq(notes.id, id))
      .run();
    const note = this.get(id);
    return { note, changes: [{ entityType: "note", entityId: id, before, after: note }] };
  }

  remove(id: string): { changes: Change[] } {
    const before = this.get(id);
    this.db.delete(notes).where(eq(notes.id, id)).run();
    return { changes: [{ entityType: "note", entityId: id, before, after: null }] };
  }
}
