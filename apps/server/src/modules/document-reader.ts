import { DocumentSuggestionSchema } from "@cockpit/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { documents } from "../db/schema.js";
import { resolveNaming } from "../lib/doc-naming.js";
import type { Suggester } from "../lib/doc-suggest.js";
import type { TextReader } from "../lib/pdf-text.js";
import { nowIso } from "../lib/time.js";
import { getSetting } from "../settings.js";
import type { DocumentService } from "./documents.js";

/**
 * Liest neue Dokumente nacheinander im Hintergrund: Text (PDF oder OCR), dann Vorschlag des lokalen Modells.
 * Nur ein Dokument gleichzeitig, damit der kleine Server nicht überlastet wird (OCR und Modell teilen sich RAM).
 */
export class DocumentReader {
  private queue: string[] = [];
  private running: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly docs: DocumentService,
    private readonly reader: TextReader,
    private readonly suggester: Suggester,
  ) {}

  enqueue(id: string): void {
    if (!this.queue.includes(id)) this.queue.push(id);
    this.running ??= this.drain();
  }

  /** Beim Start: unfertige Dokumente (neu, oder beim Lesen unterbrochen) wieder aufnehmen. */
  resume(): void {
    const ids = this.db
      .select({ id: documents.id })
      .from(documents)
      .where(and(isNull(documents.deletedAt), inArray(documents.readStatus, ["neu", "liest"])))
      .all()
      .map((r) => r.id);
    for (const id of ids) this.enqueue(id);
  }

  /** Wartet, bis die Warteschlange leer ist (für Tests). */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  private async drain(): Promise<void> {
    try {
      for (let id = this.queue.shift(); id; id = this.queue.shift()) {
        await this.process(id).catch((e) => console.error("Dokument lesen:", e));
      }
    } finally {
      this.running = null;
    }
  }

  private set(id: string, values: Partial<typeof documents.$inferInsert>) {
    this.db
      .update(documents)
      .set({ ...values, updatedAt: nowIso() })
      .where(eq(documents.id, id))
      .run();
  }

  private async process(id: string): Promise<void> {
    let doc: ReturnType<DocumentService["get"]>;
    let pdf: Uint8Array;
    try {
      doc = this.docs.get(id);
      pdf = this.docs.file(id);
    } catch {
      return; // inzwischen gelöscht
    }
    this.set(id, { readStatus: "liest", readError: null });

    let pages: string[];
    try {
      pages = await this.reader.read(pdf);
    } catch (e) {
      this.set(id, { readStatus: "fehler", readError: `Texterkennung fehlgeschlagen: ${msg(e)}` });
      return;
    }
    this.set(id, { text: pages.join("\f") });

    try {
      const suggestion = await this.suggester.suggest(pages, doc.name, {
        knownSenders: this.docs.knownSenders(),
        knownPeople: this.docs.knownPeople(),
        rules: resolveNaming(getSetting(this.db, "documents").naming),
        senderAliases: getSetting(this.db, "documents").senderAliases,
        ownName: getSetting(this.db, "documents").ownName,
      });
      this.set(id, {
        readStatus: "gelesen",
        readError: suggestion ? null : "Kein Vorschlag möglich (zu wenig Text oder kein Modell)",
        suggestionJson: suggestion
          ? JSON.stringify(DocumentSuggestionSchema.parse(suggestion))
          : null,
      });
    } catch (e) {
      // Der Text ist gelesen und durchsuchbar; nur der Vorschlag fehlt.
      this.set(id, { readStatus: "gelesen", readError: `Vorschlag nicht möglich: ${msg(e)}` });
    }
  }
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
