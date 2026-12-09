import type { MailCleanupGroup, MailCleanupPreview } from "@cockpit/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { mailAccounts, mailArchives, mails } from "../db/schema.js";
import type { GoogleClient } from "../google/client.js";
import type { GmailService } from "../google/gmail.js";
import { GMAIL_MODIFY } from "../google/gmail.js";
import { AppError } from "../lib/errors.js";
import { newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";
import { senderName } from "./mail-digest.js";

/**
 * „Postfach aufräumen“: Mails aus dem Posteingang nehmen (Archivieren = Label INBOX entfernen). Nie löschen, nie in
 * den Papierkorb. Erst Vorschau mit Zählung, dann Ausführen mit dem Token aus der Vorschau.
 */

const COUNT_MAX = 2000;
const TOKEN_TTL_MS = 5 * 60_000;
const UNSUB_SAMPLE = 10;
const BASE_QUERY = "in:inbox -is:starred";

interface GroupDef {
  key: string;
  label: string;
  hint: string;
  query: string;
  checked: boolean;
}

export const CLEANUP_GROUPS: GroupDef[] = [
  {
    key: "werbung",
    label: "Werbung",
    hint: "Älter als 7 Tage, von Google als Werbung eingestuft",
    query: "category:promotions older_than:7d",
    checked: true,
  },
  {
    key: "soziales",
    label: "Soziale Netzwerke",
    hint: "Älter als 7 Tage",
    query: "category:social older_than:7d",
    checked: true,
  },
  {
    key: "benachrichtigungen",
    label: "Benachrichtigungen",
    hint: "Älter als 30 Tage (Bestätigungen, Hinweise)",
    query: "category:updates older_than:30d",
    checked: true,
  },
  {
    key: "alt",
    label: "Alte gelesene Mails",
    hint: "Gelesen und älter als ein Jahr",
    query: "is:read older_than:1y",
    checked: false,
  },
];

type ArchiveRow = typeof mailArchives.$inferSelect;

interface Pending {
  accountId: string;
  expires: number;
  groups: Map<string, string[]>;
}

export class MailCleanupService {
  private readonly pending = new Map<string, Pending>();

  constructor(
    private readonly db: Db,
    private readonly google: GoogleClient,
    private readonly gmail: GmailService,
  ) {}

  /** Mails, die als wichtig gelten, bleiben im Posteingang */
  private importantIds(accountId: string): Set<string> {
    return new Set(
      this.db
        .select({ id: mails.externalId })
        .from(mails)
        .where(and(eq(mails.accountId, accountId), eq(mails.important, true)))
        .all()
        .map((r) => r.id),
    );
  }

  private account(id: string) {
    const acc = this.db.select().from(mailAccounts).where(eq(mailAccounts.id, id)).get();
    if (!acc) throw new AppError(404, "Dieses Postfach gibt es nicht.");
    if (acc.kind !== "gmail") throw new AppError(400, "Aufräumen geht bisher nur bei Gmail.");
    return acc;
  }

  async preview(accountId: string, now = Date.now()): Promise<MailCleanupPreview> {
    this.account(accountId);
    const canArchive = this.google.hasScope(GMAIL_MODIFY);
    if (!canArchive || !this.google.status().connected) {
      return { accountId, canArchive: false, token: null, groups: [], unsubscribe: [] };
    }
    const important = this.importantIds(accountId);
    const found = new Map<string, string[]>();
    const groups: MailCleanupGroup[] = [];
    const taken = new Set<string>();
    for (const def of CLEANUP_GROUPS) {
      const { ids, capped } = await this.gmail.allIds(`${BASE_QUERY} ${def.query}`, COUNT_MAX);
      const own = ids.filter((id) => !important.has(id) && !taken.has(id));
      for (const id of own) taken.add(id);
      found.set(def.key, own);
      groups.push({
        key: def.key,
        label: def.label,
        hint: def.hint,
        count: own.length,
        capped,
        checked: def.checked,
      });
    }
    const unsubscribe = await this.unsubscribeLinks(found.get("werbung") ?? []);
    const token = newId();
    this.pending.set(token, { accountId, expires: now + TOKEN_TTL_MS, groups: found });
    for (const [t, p] of this.pending) if (p.expires < now) this.pending.delete(t);
    return { accountId, canArchive, token, groups, unsubscribe };
  }

  /** Abmelde-Links aus einer kleinen Stichprobe der Werbung, nach Absender zusammengefasst */
  private async unsubscribeLinks(ids: string[]) {
    const bySender = new Map<string, { sender: string; url: string; count: number }>();
    for (const id of ids.slice(0, UNSUB_SAMPLE)) {
      const head = await this.gmail.head(id).catch(() => null);
      if (!head?.unsubscribe) continue;
      const sender = senderName(head.from);
      const cur = bySender.get(sender);
      if (cur) cur.count++;
      else bySender.set(sender, { sender, url: head.unsubscribe, count: 1 });
    }
    return [...bySender.values()];
  }

  /** Archiviert die gewählten Gruppen aus der Vorschau. Gibt die Änderung fürs Protokoll zurück. */
  async run(
    accountId: string,
    token: string,
    groupKeys: string[],
    now = Date.now(),
  ): Promise<{ archived: number; change: Change; summary: string }> {
    const p = this.pending.get(token);
    if (!p || p.accountId !== accountId || p.expires < now)
      throw new AppError(409, "Die Vorschau ist abgelaufen. Bitte noch einmal ansehen.");
    this.pending.delete(token);
    const ids = [...new Set(groupKeys.flatMap((k) => p.groups.get(k) ?? []))];
    if (ids.length === 0) throw new AppError(400, "Nichts zum Archivieren gewählt.");
    await this.gmail.modifyLabels(ids, { remove: ["INBOX"] }).catch((e) => {
      throw new AppError(503, e instanceof Error ? e.message : "Archivieren fehlgeschlagen.");
    });
    this.db
      .update(mails)
      .set({ read: true })
      .where(and(eq(mails.accountId, accountId), inArray(mails.externalId, ids)))
      .run();
    const row: ArchiveRow = {
      id: newId(),
      accountId,
      externalIds: ids,
      groups: groupKeys,
      state: "archiviert",
      error: null,
      createdAt: new Date().toISOString(),
    };
    this.db.insert(mailArchives).values(row).run();
    return {
      archived: ids.length,
      // „vorher“ ist derselbe Eintrag im Zustand „zurück“: Rückgängig schreibt ihn und stellt den Posteingang wieder her
      change: {
        entityType: "mail_archive",
        entityId: row.id,
        before: { ...row, state: "zurueck" },
        after: row,
      },
      summary: `${ids.length} Mails archiviert (${groupKeys.join(", ")})`,
    };
  }

  /** Rückgängig/Wiederherstellen: spiegelt den Zustand nach Gmail (im Hintergrund, Fehler landen im Eintrag) */
  readonly adapter: EntityAdapter = {
    get: (id) => this.db.select().from(mailArchives).where(eq(mailArchives.id, id)).get(),
    put: (row) => {
      const r = row as ArchiveRow;
      this.db
        .insert(mailArchives)
        .values(r)
        .onConflictDoUpdate({ target: mailArchives.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(mailArchives).where(eq(mailArchives.id, id)).run();
    },
    afterChange: (id) => {
      const row = this.db.select().from(mailArchives).where(eq(mailArchives.id, id)).get();
      if (!row) return;
      const change = row.state === "zurueck" ? { add: ["INBOX"] } : { remove: ["INBOX"] };
      void this.gmail
        .modifyLabels(row.externalIds, change)
        .then(() => {
          if (row.error)
            this.db.update(mailArchives).set({ error: null }).where(eq(mailArchives.id, id)).run();
        })
        .catch((e) => {
          this.db
            .update(mailArchives)
            .set({ error: e instanceof Error ? e.message : "Gmail nicht erreichbar" })
            .where(eq(mailArchives.id, id))
            .run();
        });
    },
  };
}
