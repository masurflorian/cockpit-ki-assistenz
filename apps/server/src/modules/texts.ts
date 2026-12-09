import { and, eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { generatedTexts } from "../db/schema.js";
import { newId } from "../lib/tx.js";

type Kind = "briefing" | "review" | "mails";

export function getStoredText(db: Db, kind: Kind, period: string): string | null {
  return (
    db
      .select()
      .from(generatedTexts)
      .where(and(eq(generatedTexts.kind, kind), eq(generatedTexts.period, period)))
      .get()?.text ?? null
  );
}

/** Text für einen Zeitraum speichern; ein neuer Text ersetzt den alten. */
export function storeText(
  db: Db,
  input: { kind: Kind; period: string; text: string; model: string },
): void {
  db.insert(generatedTexts)
    .values({ id: newId(), ...input })
    .onConflictDoUpdate({
      target: [generatedTexts.kind, generatedTexts.period],
      set: { text: input.text, model: input.model, createdAt: new Date().toISOString() },
    })
    .run();
}
