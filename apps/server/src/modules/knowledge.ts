import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KnowledgeHit, KnowledgeNote } from "@cockpit/shared";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { knowledgeChunks, knowledgeNotes } from "../db/schema.js";
import type { Embedder } from "../lib/embeddings.js";
import { AppError, notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";

type Row = typeof knowledgeNotes.$inferSelect;

const toDto = (r: Row): KnowledgeNote => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  topic: r.topic,
  bodyMd: r.bodyMd,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  trashedAt: r.trashedAt,
});

export function slugify(text: string): string {
  return (
    text
      .toLocaleLowerCase("de")
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "notiz"
  );
}

/** Absätze zu Abschnitten von höchstens ~700 Zeichen zusammenfassen. Titel steht vorne für Kontext. */
export function chunk(title: string, body: string, max = 700): string[] {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const p of paragraphs) {
    if (current && current.length + p.length + 2 > max) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${p}` : p;
  }
  if (current) chunks.push(current);
  if (chunks.length === 0) chunks.push("");
  return chunks.map((c) => `${title}\n${c}`.trim());
}

/** Suchbegriffe für FTS5 entschärfen: nur Wörter, jeweils als Präfix, ODER-verknüpft. */
function ftsQuery(q: string): string | null {
  const words = q.toLocaleLowerCase("de").match(/[\p{L}\p{N}]{2,}/gu);
  if (!words || words.length === 0) return null;
  return [...new Set(words)].map((w) => `"${w}"*`).join(" OR ");
}

const TRASH_DAYS = 30;
const RRF_K = 60;

export interface RememberInput {
  title: string;
  topic: string;
  content: string;
  mode: "ergaenzen" | "ersetzen";
}

export class KnowledgeService {
  private embedding: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly embedder: Embedder,
    /** Ordner für den Markdown-Spiegel; null = kein Spiegel (Tests). */
    private readonly mirrorDir: string | null,
  ) {}

  readonly adapter: EntityAdapter = {
    get: (id) => this.row(id),
    put: (row) => {
      const r = row as Row;
      this.db
        .insert(knowledgeNotes)
        .values(r)
        .onConflictDoUpdate({ target: knowledgeNotes.id, set: r })
        .run();
    },
    remove: (id) => this.hardDelete(id),
    afterChange: (id) => this.afterWrite(id),
  };

  private row(id: string) {
    return this.db.select().from(knowledgeNotes).where(eq(knowledgeNotes.id, id)).get();
  }

  private bySlug(slug: string) {
    return this.db.select().from(knowledgeNotes).where(eq(knowledgeNotes.slug, slug)).get();
  }

  list(): KnowledgeNote[] {
    return this.db
      .select()
      .from(knowledgeNotes)
      .where(isNull(knowledgeNotes.trashedAt))
      .orderBy(asc(knowledgeNotes.topic), asc(knowledgeNotes.title))
      .all()
      .map(toDto);
  }

  trash(): KnowledgeNote[] {
    return this.db
      .select()
      .from(knowledgeNotes)
      .where(isNotNull(knowledgeNotes.trashedAt))
      .orderBy(desc(knowledgeNotes.trashedAt))
      .all()
      .map(toDto);
  }

  get(slug: string): KnowledgeNote {
    const row = this.bySlug(slug);
    if (!row || row.trashedAt) throw notFound("Notiz");
    return toDto(row);
  }

  recent(limit = 5) {
    return this.db
      .select({
        slug: knowledgeNotes.slug,
        title: knowledgeNotes.title,
        updatedAt: knowledgeNotes.updatedAt,
      })
      .from(knowledgeNotes)
      .where(isNull(knowledgeNotes.trashedAt))
      .orderBy(desc(knowledgeNotes.updatedAt))
      .limit(limit)
      .all();
  }

  /**
   * Etwas merken: legt eine Notiz an oder ergänzt/ersetzt eine bestehende (gleicher Titel).
   * Eine Notiz im Papierkorb wird dabei wiederhergestellt.
   */
  remember(input: RememberInput): { note: KnowledgeNote; created: boolean; changes: Change[] } {
    const title = input.title.trim();
    const content = input.content.trim();
    if (!title || !content) throw new AppError(400, "Titel und Inhalt dürfen nicht leer sein");
    const slug = slugify(title);
    const result = inTx(this.db, () => {
      const before = this.bySlug(slug);
      const now = nowIso();
      if (!before) {
        const row: Row = {
          id: newId(),
          slug,
          title,
          topic: input.topic.trim() || "Allgemein",
          bodyMd: content,
          createdAt: now,
          updatedAt: now,
          trashedAt: null,
        };
        this.db.insert(knowledgeNotes).values(row).run();
        this.reindex(row.id);
        const after = this.row(row.id) as Row;
        return {
          note: toDto(after),
          created: true,
          changes: [
            { entityType: "knowledge_note" as const, entityId: row.id, before: null, after },
          ],
        };
      }
      const base = before.trashedAt ? "" : before.bodyMd;
      const bodyMd = input.mode === "ersetzen" || !base ? content : `${base}\n\n${content}`;
      this.db
        .update(knowledgeNotes)
        .set({
          bodyMd,
          topic: input.topic.trim() || before.topic,
          title,
          updatedAt: now,
          trashedAt: null,
        })
        .where(eq(knowledgeNotes.id, before.id))
        .run();
      this.reindex(before.id);
      const after = this.row(before.id) as Row;
      return {
        note: toDto(after),
        created: false,
        changes: [{ entityType: "knowledge_note" as const, entityId: before.id, before, after }],
      };
    });
    this.afterWrite(result.note.id, { reindexed: true });
    return result;
  }

  /** In den Papierkorb: sofort raus aus Suche, Kontext und Markdown-Spiegel. */
  moveToTrash(slug: string): { changes: Change[] } {
    const before = this.bySlug(slug);
    if (!before || before.trashedAt) throw notFound("Notiz");
    const changes = inTx(this.db, () => {
      const now = nowIso();
      this.db
        .update(knowledgeNotes)
        .set({ trashedAt: now, updatedAt: now })
        .where(eq(knowledgeNotes.id, before.id))
        .run();
      this.reindex(before.id);
      return [
        {
          entityType: "knowledge_note" as const,
          entityId: before.id,
          before,
          after: this.row(before.id) as Row,
        },
      ];
    });
    this.afterWrite(before.id, { reindexed: true });
    return { changes };
  }

  restoreFromTrash(slug: string): { changes: Change[] } {
    const before = this.bySlug(slug);
    if (!before?.trashedAt) throw notFound("Notiz im Papierkorb");
    const changes = inTx(this.db, () => {
      this.db
        .update(knowledgeNotes)
        .set({ trashedAt: null, updatedAt: nowIso() })
        .where(eq(knowledgeNotes.id, before.id))
        .run();
      this.reindex(before.id);
      return [
        {
          entityType: "knowledge_note" as const,
          entityId: before.id,
          before,
          after: this.row(before.id) as Row,
        },
      ];
    });
    this.afterWrite(before.id, { reindexed: true });
    return { changes };
  }

  /**
   * Endgültig löschen: Notiz, Abschnitte, Such- und Vektorindex, Spiegeldatei.
   * Das Aktivitätsprotokoll bereinigt der Aufrufer (ActivityService.redactEntity).
   */
  hardDelete(id: string): void {
    const row = this.row(id);
    inTx(this.db, () => {
      this.clearIndex(id);
      this.db.delete(knowledgeNotes).where(eq(knowledgeNotes.id, id)).run();
    });
    if (row) this.removeMirror(row.slug);
  }

  /** Notizen, die länger als 30 Tage im Papierkorb liegen. */
  expiredTrash(now = new Date()): string[] {
    const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000).toISOString();
    return this.db
      .select({ id: knowledgeNotes.id })
      .from(knowledgeNotes)
      .where(and(isNotNull(knowledgeNotes.trashedAt), lt(knowledgeNotes.trashedAt, cutoff)))
      .all()
      .map((r) => r.id);
  }

  // ---------- Suchindex ----------

  private clearIndex(noteId: string) {
    const ids = this.db
      .select({ id: knowledgeChunks.id })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.noteId, noteId))
      .all()
      .map((r) => r.id);
    const client = this.db.$client;
    const delFts = client.prepare("delete from knowledge_fts where rowid = ?");
    const delVec = client.prepare("delete from knowledge_vec where rowid = ?");
    for (const id of ids) {
      delFts.run(id);
      delVec.run(BigInt(id));
    }
    this.db.delete(knowledgeChunks).where(eq(knowledgeChunks.noteId, noteId)).run();
  }

  /** Abschnitte + Stichwortindex neu aufbauen (synchron, in Transaktion). Vektoren folgen asynchron. */
  private reindex(noteId: string) {
    inTx(this.db, () => {
      this.clearIndex(noteId);
      const note = this.row(noteId);
      if (!note || note.trashedAt) return;
      const insFts = this.db.$client.prepare(
        "insert into knowledge_fts(rowid, text) values (?, ?)",
      );
      chunk(note.title, note.bodyMd).forEach((text, ord) => {
        const inserted = this.db
          .insert(knowledgeChunks)
          .values({ noteId, ord, text })
          .returning({ id: knowledgeChunks.id })
          .get();
        insFts.run(inserted.id, text);
      });
    });
  }

  private afterWrite(noteId: string, opts: { reindexed?: boolean } = {}) {
    if (!opts.reindexed) this.reindex(noteId);
    const row = this.row(noteId);
    if (row?.trashedAt || !row) {
      if (row) this.removeMirror(row.slug);
    } else {
      this.writeMirror(row);
    }
    void this.embedPending();
  }

  /** Fehlende oder veraltete Vektoren berechnen. Läuft nie doppelt; Fehler (Ollama aus) sind harmlos. */
  embedPending(): Promise<void> {
    if (this.embedding) return this.embedding;
    this.embedding = (async () => {
      try {
        for (;;) {
          const pending = this.db
            .select({ id: knowledgeChunks.id, text: knowledgeChunks.text })
            .from(knowledgeChunks)
            // fehlt oder stammt von einem anderen Modell
            .where(
              or(
                isNull(knowledgeChunks.embeddingModel),
                ne(knowledgeChunks.embeddingModel, this.embedder.model),
              ),
            )
            .limit(16)
            .all();
          if (pending.length === 0) return;
          const vectors = await this.embedder.embed(pending.map((p) => p.text));
          if (!vectors) return;
          inTx(this.db, () => {
            const del = this.db.$client.prepare("delete from knowledge_vec where rowid = ?");
            const ins = this.db.$client.prepare(
              "insert into knowledge_vec(rowid, embedding) values (?, ?)",
            );
            pending.forEach((p, i) => {
              // Abschnitt kann inzwischen gelöscht sein
              const still = this.db
                .select({ id: knowledgeChunks.id })
                .from(knowledgeChunks)
                .where(eq(knowledgeChunks.id, p.id))
                .get();
              if (!still) return;
              del.run(BigInt(p.id));
              ins.run(BigInt(p.id), vectors[i] as Float32Array);
              this.db
                .update(knowledgeChunks)
                .set({ embeddingModel: this.embedder.model, embeddedAt: nowIso() })
                .where(eq(knowledgeChunks.id, p.id))
                .run();
            });
          });
        }
      } finally {
        this.embedding = null;
      }
    })();
    return this.embedding;
  }

  /**
   * Hybride Suche: Stichwort (FTS5) + Bedeutung (Vektoren), zusammengeführt per Reciprocal Rank Fusion.
   * Ohne Ollama nur Stichwortsuche.
   */
  async search(query: string, limit = 5): Promise<KnowledgeHit[]> {
    const rankings: number[][] = [];
    const fts = ftsQuery(query);
    if (fts) {
      const rows = this.db.$client
        .prepare(
          "select rowid as id from knowledge_fts where knowledge_fts match ? order by bm25(knowledge_fts) limit 20",
        )
        .all(fts) as { id: number }[];
      rankings.push(rows.map((r) => r.id));
    }
    const vec = await this.embedder.embed([query]);
    if (vec?.[0]) {
      const rows = this.db.$client
        .prepare(
          "select rowid as id from knowledge_vec where embedding match ? and k = 20 order by distance",
        )
        .all(vec[0]) as { id: number | bigint }[];
      rankings.push(rows.map((r) => Number(r.id)));
    }

    const scores = new Map<number, number>();
    for (const ranking of rankings) {
      for (const [rank, id] of ranking.entries()) {
        scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + rank + 1));
      }
    }
    if (scores.size === 0) return [];

    const chunks = this.db
      .select({
        id: knowledgeChunks.id,
        text: knowledgeChunks.text,
        slug: knowledgeNotes.slug,
        title: knowledgeNotes.title,
        topic: knowledgeNotes.topic,
      })
      .from(knowledgeChunks)
      .innerJoin(knowledgeNotes, eq(knowledgeChunks.noteId, knowledgeNotes.id))
      .where(and(inArray(knowledgeChunks.id, [...scores.keys()]), isNull(knowledgeNotes.trashedAt)))
      .all();

    const best = new Map<string, KnowledgeHit>();
    for (const c of chunks) {
      const score = scores.get(c.id) ?? 0;
      const prev = best.get(c.slug);
      if (!prev || score > prev.score) {
        best.set(c.slug, {
          slug: c.slug,
          title: c.title,
          topic: c.topic,
          snippet: c.text.slice(0, 400),
          score,
        });
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  // ---------- Markdown-Spiegel (Einbahnstraße DB → Dateien) ----------

  private mirrorPath(slug: string) {
    return this.mirrorDir ? join(this.mirrorDir, `${slug}.md`) : null;
  }

  private writeMirror(row: Row) {
    const path = this.mirrorPath(row.slug);
    if (!path || !this.mirrorDir) return;
    mkdirSync(this.mirrorDir, { recursive: true });
    const front = `---\ntitel: ${JSON.stringify(row.title)}\nthema: ${JSON.stringify(row.topic)}\naktualisiert: ${row.updatedAt}\n---\n\n`;
    writeFileSync(path, `${front}# ${row.title}\n\n${row.bodyMd}\n`, "utf8");
  }

  private removeMirror(slug: string) {
    const path = this.mirrorPath(slug);
    if (path) rmSync(path, { force: true });
  }

  /** Spiegel komplett abgleichen (beim Start). */
  syncMirror(): void {
    if (!this.mirrorDir) return;
    mkdirSync(this.mirrorDir, { recursive: true });
    const live = this.db
      .select()
      .from(knowledgeNotes)
      .where(isNull(knowledgeNotes.trashedAt))
      .all();
    const keep = new Set(live.map((r) => `${r.slug}.md`));
    for (const f of readdirSync(this.mirrorDir)) {
      if (f.endsWith(".md") && !keep.has(f)) rmSync(join(this.mirrorDir, f), { force: true });
    }
    for (const r of live) this.writeMirror(r);
  }
}
