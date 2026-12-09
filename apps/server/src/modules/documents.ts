import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  DOCUMENT_CATEGORIES,
  type Document,
  type DocumentArea,
  type DocumentCollection,
  type DocumentPatch,
  DocumentSuggestionSchema,
  PRIVATE_AREAS,
} from "@cockpit/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import type { Db } from "../db/index.js";
import { documents } from "../db/schema.js";
import { areaFor, inCollection } from "../lib/doc-areas.js";
import { AppError, notFound } from "../lib/errors.js";
import { nowIso } from "../lib/time.js";
import { newId } from "../lib/tx.js";
import { getSetting } from "../settings.js";

type Row = typeof documents.$inferSelect;

const parseSuggestion = (json: string | null): Document["suggestion"] => {
  if (!json) return null;
  try {
    const s = DocumentSuggestionSchema.parse(JSON.parse(json));
    return { ...s, ...areaFor(s.name, s.category) };
  } catch {
    return null;
  }
};

const toDto = (r: Row): Document => ({
  id: r.id,
  name: r.name,
  category: r.category as Document["category"],
  area: r.area as DocumentArea,
  taxRelevant: r.taxRelevant,
  private: r.private,
  pageCount: r.pageCount,
  sizeBytes: r.sizeBytes,
  readStatus: r.readStatus as Document["readStatus"],
  readError: r.readError,
  suggestion: parseSuggestion(r.suggestionJson),
  createdAt: r.createdAt,
});

/** Ablageort der PDF-Dateien. */
export interface FileStore {
  write(path: string, data: Uint8Array): void;
  read(path: string): Uint8Array | null;
  remove(path: string): void;
}

export class DiskStore implements FileStore {
  constructor(private readonly dir: string) {}
  private full(path: string) {
    return join(this.dir, path);
  }
  write(path: string, data: Uint8Array) {
    mkdirSync(dirname(this.full(path)), { recursive: true });
    writeFileSync(this.full(path), data);
  }
  read(path: string) {
    try {
      return readFileSync(this.full(path));
    } catch {
      return null;
    }
  }
  remove(path: string) {
    rmSync(this.full(path), { force: true });
  }
}

/** Für Tests: alles im Arbeitsspeicher. */
export class MemoryStore implements FileStore {
  private readonly files = new Map<string, Uint8Array>();
  write(path: string, data: Uint8Array) {
    this.files.set(path, data);
  }
  read(path: string) {
    return this.files.get(path) ?? null;
  }
  remove(path: string) {
    this.files.delete(path);
  }
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 40;

export interface Upload {
  name: string;
  type: string;
  data: Uint8Array;
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF
const isPdf = (d: Uint8Array) => PDF_MAGIC.every((b, i) => d[i] === b);
const isJpeg = (d: Uint8Array) => d[0] === 0xff && d[1] === 0xd8;
const isPng = (d: Uint8Array) => d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47;

const A4 = { w: 595.28, h: 841.89 };

export class DocumentService {
  /** Wird nach dem Ablegen eines neuen Dokuments aufgerufen (startet das Lesen im Hintergrund). */
  onCreated: (id: string) => void = () => {};

  constructor(
    private readonly db: Db,
    private readonly store: FileStore,
  ) {}

  private row(id: string): Row {
    const r = this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
      .get();
    if (!r) throw notFound("Dokument");
    return r;
  }

  list(
    opts: { q?: string; category?: string; area?: string; collection?: DocumentCollection } = {},
  ): Document[] {
    const conds = [isNull(documents.deletedAt)];
    if (opts.category && (DOCUMENT_CATEGORIES as readonly string[]).includes(opts.category)) {
      conds.push(eq(documents.category, opts.category));
    }
    if (opts.area) conds.push(eq(documents.area, opts.area));
    const q = opts.q?.trim();
    if (q) {
      const pattern = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      conds.push(
        sql`(${documents.name} LIKE ${pattern} ESCAPE '\\' OR ${documents.text} LIKE ${pattern} ESCAPE '\\')`,
      );
    }
    return this.db
      .select()
      .from(documents)
      .where(and(...conds))
      .orderBy(desc(documents.createdAt))
      .all()
      .map(toDto)
      .filter((d) => !opts.collection || inCollection(opts.collection, d));
  }

  get(id: string): Document {
    return toDto(this.row(id));
  }

  /** Eine PDF-Datei oder mehrere Seitenfotos (JPEG/PNG) werden zu EINEM PDF; das Ergebnis ist das Original. */
  async create(
    uploads: Upload[],
    meta: { name?: string; category?: string; keepDuplicate?: boolean } = {},
  ): Promise<Document> {
    const first = uploads[0];
    if (!first) throw new AppError(400, "Keine Datei erhalten");
    if (uploads.length > MAX_FILES)
      throw new AppError(400, `Höchstens ${MAX_FILES} Dateien auf einmal`);
    for (const u of uploads) {
      if (u.data.byteLength === 0) throw new AppError(400, `„${u.name}“ ist leer`);
      if (u.data.byteLength > MAX_FILE_BYTES)
        throw new AppError(400, `„${u.name}“ ist größer als 25 MB`);
    }

    // Prüfsumme über alle Dateien in Upload-Reihenfolge: dieselbe Datei noch einmal hochgeladen = Dublette
    const hash = createHash("sha256");
    for (const u of uploads) hash.update(u.data);
    const sha256 = hash.digest("hex");
    if (!meta.keepDuplicate) {
      const twin = this.db
        .select({ id: documents.id, name: documents.name, createdAt: documents.createdAt })
        .from(documents)
        .where(and(eq(documents.sha256, sha256), isNull(documents.deletedAt)))
        .get();
      if (twin) {
        throw new AppError(409, `Gibt es schon als „${twin.name}“`, { duplicateOf: twin });
      }
    }

    let pdf: Uint8Array;
    let pageCount: number;
    if (uploads.length === 1 && isPdf(first.data)) {
      try {
        const loaded = await PDFDocument.load(first.data, { ignoreEncryption: false });
        pageCount = loaded.getPageCount();
      } catch {
        throw new AppError(400, "Die PDF-Datei ist beschädigt oder verschlüsselt");
      }
      pdf = first.data;
    } else {
      const doc = await PDFDocument.create();
      for (const u of uploads) {
        const png = isPng(u.data);
        if (!png && !isJpeg(u.data)) {
          throw new AppError(400, `„${u.name}“ ist weder PDF noch JPEG/PNG`);
        }
        let img: Awaited<ReturnType<typeof doc.embedJpg>>;
        try {
          img = png ? await doc.embedPng(u.data) : await doc.embedJpg(u.data);
        } catch {
          throw new AppError(400, `„${u.name}“ lässt sich nicht lesen`);
        }
        // Seite in A4-Breite, Höhe nach Seitenverhältnis des Fotos (nichts wird beschnitten)
        const scale = A4.w / img.width;
        const page = doc.addPage([A4.w, img.height * scale]);
        page.drawImage(img, { x: 0, y: 0, width: A4.w, height: img.height * scale });
      }
      pageCount = doc.getPageCount();
      pdf = await doc.save();
    }

    const id = newId();
    const now = nowIso();
    const filePath = `${now.slice(0, 4)}/${id}.pdf`;
    const cleanName = (meta.name ?? first.name.replace(/\.[^.]+$/, "")).trim().slice(0, 160);
    const category = (DOCUMENT_CATEGORIES as readonly string[]).includes(meta.category ?? "")
      ? (meta.category as string)
      : "sonstiges";
    this.store.write(filePath, pdf);
    try {
      this.db
        .insert(documents)
        .values({
          id,
          name: cleanName || "Dokument",
          category,
          ...areaFor(cleanName || "Dokument", category),
          filePath,
          pageCount,
          sizeBytes: pdf.byteLength,
          sha256,
          updatedAt: now,
        })
        .run();
    } catch (e) {
      this.store.remove(filePath);
      throw e;
    }
    this.onCreated(id);
    return this.get(id);
  }

  update(id: string, patch: DocumentPatch): Document {
    const before = this.row(id);
    const set: Partial<Row> = { updatedAt: nowIso() };
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.category !== undefined) set.category = patch.category;
    // Neue Benennung (Vorschlag übernommen) ohne ausdrücklichen Bereich: Bereich neu ableiten, aber nur, solange
    // er noch auf „Sonstiges“ steht; einen von Hand gesetzten Bereich überschreibt das nie
    if (
      patch.area === undefined &&
      (patch.name !== undefined || patch.category !== undefined) &&
      before.area === "sonstiges"
    ) {
      const derived = areaFor(patch.name ?? before.name, patch.category ?? before.category);
      set.area = derived.area;
      if (derived.taxRelevant) set.taxRelevant = true;
    }
    if (patch.area !== undefined) set.area = patch.area;
    if (patch.taxRelevant !== undefined) set.taxRelevant = patch.taxRelevant;
    if (patch.private !== undefined) set.private = patch.private;
    if (patch.dismissSuggestion) set.suggestionJson = null;
    this.db.update(documents).set(set).where(eq(documents.id, id)).run();
    return this.get(id);
  }

  /** Bisher verwendete Absender-Schreibweisen (für einheitliche Namen). */
  knownSenders(): string[] {
    return this.db
      .selectDistinct({ sender: documents.sender })
      .from(documents)
      .where(isNull(documents.deletedAt))
      .all()
      .flatMap((r) => (r.sender ? [r.sender] : []));
  }

  /** Bisher verwendete Schreibweisen von Personen (Arbeitnehmer bei Lohnabrechnungen). */
  knownPeople(): string[] {
    return this.db
      .selectDistinct({ person: documents.person })
      .from(documents)
      .where(isNull(documents.deletedAt))
      .all()
      .flatMap((r) => (r.person ? [r.person] : []));
  }

  /** Zum erneuten Lesen vormerken (z. B. nach einer Verbesserung der Benennung): alter Vorschlag fällt weg. */
  requeue(id: string): void {
    this.row(id);
    this.db
      .update(documents)
      .set({ readStatus: "neu", readError: null, suggestionJson: null, updatedAt: nowIso() })
      .where(eq(documents.id, id))
      .run();
    this.onCreated(id);
  }

  /**
   * Privat = Schalter am Dokument, ein privater Bereich (Gesundheit, Finanzen, Arbeit & Lohn) oder eine Kategorie
   * in der Liste der privaten Kategorien (alte Einstellung, gilt weiter, bis die Kategorien entfallen).
   */
  isPrivate(id: string): boolean {
    const r = this.row(id);
    return (
      r.private ||
      PRIVATE_AREAS.includes(r.area as DocumentArea) ||
      getSetting(this.db, "documents").privateCategories.includes(r.category)
    );
  }

  /** Gelesener Text, Seite für Seite; null, solange das Dokument noch nicht gelesen wurde. */
  pages(id: string): string[] | null {
    const r = this.row(id);
    return r.text == null ? null : r.text.split("\f");
  }

  /** PDF-Bytes des Originals. */
  file(id: string): Uint8Array {
    const data = this.store.read(this.row(id).filePath);
    if (!data) throw new AppError(404, "Die Datei dieses Dokuments fehlt auf dem Server");
    return data;
  }

  /** In den Papierkorb: Eintrag verschwindet, Datei bleibt bis zum endgültigen Löschen erhalten. */
  remove(id: string): void {
    this.row(id);
    const now = nowIso();
    this.db
      .update(documents)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(documents.id, id))
      .run();
  }
}
