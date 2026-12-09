import type { UIMessage } from "ai";
import { asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { chatMessages, chatSessions } from "../db/schema.js";
import { nowIso } from "../lib/time.js";
import { inTx, newId } from "../lib/tx.js";

/** Version des gespeicherten Nachrichtenformats (AI SDK 7 UIMessage). Bei Wechsel hochzählen. */
export const FORMAT_VERSION = 1;

export class ChatStore {
  constructor(private readonly db: Db) {}

  /** Aktive Session (die jüngste nicht archivierte), bei Bedarf neu angelegt. */
  activeSession(): { id: string; createdAt: string } {
    const row = this.db
      .select()
      .from(chatSessions)
      .where(isNull(chatSessions.archivedAt))
      .orderBy(desc(chatSessions.createdAt))
      .get();
    if (row) return { id: row.id, createdAt: row.createdAt };
    return this.newSession();
  }

  /** Frühere (archivierte) Gespräche, neueste zuerst, mit Vorschau der ersten Nachricht. */
  listArchived(): {
    id: string;
    createdAt: string;
    archivedAt: string;
    preview: string;
    messages: number;
  }[] {
    const sessions = this.db
      .select()
      .from(chatSessions)
      .where(isNotNull(chatSessions.archivedAt))
      .orderBy(desc(chatSessions.createdAt))
      .all();
    return sessions
      .map((s) => {
        const messages = this.load(s.id);
        const first = messages.find((m) => m.role === "user");
        const preview = (first?.parts ?? [])
          .flatMap((p) => (p.type === "text" ? [p.text] : []))
          .join(" ")
          .replace(/\s+/g, " ")
          .slice(0, 90);
        return {
          id: s.id,
          createdAt: s.createdAt,
          archivedAt: s.archivedAt as string,
          preview,
          messages: messages.length,
        };
      })
      .filter((s) => s.messages > 0);
  }

  /** Neue Session; alte wird archiviert (nicht gelöscht). */
  newSession(): { id: string; createdAt: string } {
    return inTx(this.db, () => {
      this.db
        .update(chatSessions)
        .set({ archivedAt: nowIso() })
        .where(isNull(chatSessions.archivedAt))
        .run();
      const id = newId();
      const createdAt = nowIso();
      this.db.insert(chatSessions).values({ id, createdAt }).run();
      return { id, createdAt };
    });
  }

  load(sessionId: string): UIMessage[] {
    return this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, sessionId))
      .orderBy(asc(chatMessages.seq))
      .all()
      .filter((r) => r.formatVersion === FORMAT_VERSION)
      .map((r) => ({ id: r.id, role: r.role, parts: JSON.parse(r.partsJson) }) as UIMessage);
  }

  /** Speichert den kompletten Verlauf der Session (neue Nachrichten anlegen, geänderte aktualisieren). */
  save(sessionId: string, messages: UIMessage[]): void {
    inTx(this.db, () => {
      messages.forEach((m, seq) => {
        const values = {
          id: m.id,
          sessionId,
          seq,
          role: m.role,
          partsJson: JSON.stringify(m.parts),
          formatVersion: FORMAT_VERSION,
        };
        this.db
          .insert(chatMessages)
          .values(values)
          .onConflictDoUpdate({
            target: chatMessages.id,
            set: { seq, partsJson: values.partsJson, formatVersion: FORMAT_VERSION },
          })
          .run();
      });
    });
  }
}

/**
 * Offene Freigaben automatisch ablehnen (z. B. wenn eine neue Nachricht kommt) und alle
 * Werkzeug-Aufrufe in älteren Nachrichten abschließen: Ein Aufruf, der nie ein Ergebnis bekam
 * (unbeantwortete oder nie ausgeführte Freigabe), würde sonst jede weitere Anfrage mit
 * „Tool results are missing“ scheitern lassen.
 * `resume` = Index der Nachricht, die gerade mit Freigabe-Antworten fortgesetzt wird: dort
 * werden nur noch unbeantwortete Freigaben abgelehnt, beantwortete bleiben für die Ausführung.
 */
export function denyPendingApprovals(
  messages: UIMessage[],
  reason: string,
  resume?: number,
): UIMessage[] {
  return messages.map((m, i) => {
    if (m.role !== "assistant") return m;
    const resuming = i === resume;
    let changed = false;
    const parts = m.parts.map((p) => {
      if (!("state" in p) || !("approval" in p) || !p.approval) return p;
      const open = p.state === "approval-requested";
      const unexecuted = p.state === "approval-responded";
      if (open || (unexecuted && !resuming)) {
        changed = true;
        const approval = { ...p.approval, approved: false, reason };
        return {
          ...p,
          state: resuming ? "approval-responded" : "output-denied",
          approval,
        } as unknown as typeof p;
      }
      return p;
    });
    return changed ? { ...m, parts } : m;
  });
}

/**
 * Übernimmt aus einer vom Browser geschickten Nachricht NUR die Freigabe-Antworten (ja/nein + Grund)
 * in die gespeicherte Fassung. Alles andere (z. B. Tool-Eingaben) bleibt serverseitig unverändert.
 */
export function applyApprovalResponses(stored: UIMessage, incoming: UIMessage): UIMessage {
  const responses = new Map<string, { approved: boolean; reason?: string }>();
  for (const p of incoming.parts) {
    if ("state" in p && p.state === "approval-responded" && "approval" in p && p.approval) {
      const a = p.approval as { id: string; approved: boolean; reason?: string };
      responses.set(a.id, { approved: a.approved === true, reason: a.reason?.slice(0, 300) });
    }
  }
  const parts = stored.parts.map((p) => {
    if (!("state" in p) || p.state !== "approval-requested" || !("approval" in p) || !p.approval) {
      return p;
    }
    const answer = responses.get(p.approval.id);
    if (!answer) return p;
    return {
      ...p,
      state: "approval-responded",
      approval: { ...p.approval, approved: answer.approved, reason: answer.reason },
    } as unknown as typeof p;
  });
  return { ...stored, parts };
}

/**
 * Verlauf für das Modell kürzen: nur an Grenzen von Nutzernachrichten schneiden (nie zwischen
 * Tool-Aufruf und Ergebnis) und nach Größe statt nach Anzahl.
 */
export function contextWindow(messages: UIMessage[], maxChars = 60_000): UIMessage[] {
  let size = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    size += JSON.stringify(messages[i]).length;
    if (messages[i]?.role === "user") {
      if (size > maxChars && start < messages.length) break;
      start = i;
    }
  }
  return messages.slice(start);
}
