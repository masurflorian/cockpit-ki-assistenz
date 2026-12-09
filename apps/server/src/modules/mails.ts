import type { MailAccess, MailAccount, MailDetail, MailItem } from "@cockpit/shared";
import { and, count, desc, eq, inArray, lt } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { mailAccounts, mailSenders, mails } from "../db/schema.js";
import type { GoogleClient } from "../google/client.js";
import { GoogleError } from "../google/client.js";
import type { GmailService } from "../google/gmail.js";
import { AppError } from "../lib/errors.js";
import { type MailClassifier, mailSource, normalizeSender, senderAddress } from "../lib/mail-ai.js";
import { nowIso } from "../lib/time.js";
import { newId } from "../lib/tx.js";
import type { Change, EntityAdapter } from "./activity.js";
import type { MailProposalService } from "./mail-proposals.js";

/** Höchstens so viele neue Mails je Abruf (später kostet jede eine Kurzfassung) */
export const MAX_PER_RUN = 50;
/** Erstabruf: nur so viele Tage zurück */
export const FIRST_DAYS = 7;
/** Abruf auf Zuruf der Oberfläche höchstens so oft */
const MIN_GAP_MS = 60_000;
/** Werbung, Soziales, Spam und Papierkorb bleiben draußen */
const SKIP_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "SPAM", "TRASH"];

type AccountRow = typeof mailAccounts.$inferSelect;
type MailRow = typeof mails.$inferSelect;
export type MailSender = typeof mailSenders.$inferSelect;
/** Push nur für Mails, die höchstens so alt sind (danach ist es keine Neuigkeit mehr) */
const PUSH_MAX_AGE_MS = 24 * 3600_000;

const toItem = (m: MailRow): MailItem => ({
  id: m.id,
  accountId: m.accountId,
  externalId: m.externalId,
  from: m.from,
  subject: m.subject,
  date: m.date,
  read: m.read,
  aiState: m.aiState,
  summary: m.summary,
  important: m.important,
  reason: m.reason,
  importantBy: m.importantBy,
});

export class MailService {
  private running: Promise<number> | null = null;
  private lastRun = 0;

  constructor(
    private readonly db: Db,
    private readonly google: GoogleClient,
    private readonly gmail: GmailService,
    private readonly classifier: MailClassifier | null = null,
    private readonly proposals: MailProposalService | null = null,
  ) {}

  // ---------- Absender-Liste „immer/nie wichtig“ ----------
  readonly senderAdapter: EntityAdapter = {
    get: (id) => this.db.select().from(mailSenders).where(eq(mailSenders.id, id)).get(),
    put: (row) => {
      const r = row as MailSender;
      this.db
        .insert(mailSenders)
        .values(r)
        .onConflictDoUpdate({ target: mailSenders.id, set: r })
        .run();
    },
    remove: (id) => {
      this.db.delete(mailSenders).where(eq(mailSenders.id, id)).run();
    },
  };

  senders(): MailSender[] {
    return this.db.select().from(mailSenders).orderBy(mailSenders.pattern).all();
  }

  /** Absender (Adresse oder Domain) immer/nie wichtig; „normal“ nimmt ihn von der Liste */
  setSender(
    input: string,
    verdict: "immer" | "nie" | "normal",
  ): { sender: string; changes: Change[] } {
    const pattern = normalizeSender(input);
    if (!pattern)
      throw new AppError(
        400,
        "Bitte eine Mail-Adresse (name@beispiel.de) oder Domain (beispiel.de).",
      );
    const before = this.db.select().from(mailSenders).where(eq(mailSenders.pattern, pattern)).get();
    if (verdict === "normal") {
      if (!before) return { sender: pattern, changes: [] };
      this.senderAdapter.remove(before.id);
      return {
        sender: pattern,
        changes: [{ entityType: "mail_sender", entityId: before.id, before, after: null }],
      };
    }
    if (before?.verdict === verdict) return { sender: pattern, changes: [] };
    const id = before?.id ?? newId();
    if (before) this.db.update(mailSenders).set({ verdict }).where(eq(mailSenders.id, id)).run();
    else this.db.insert(mailSenders).values({ id, pattern, verdict }).run();
    const after = this.senderAdapter.get(id) ?? null;
    return {
      sender: pattern,
      changes: [{ entityType: "mail_sender", entityId: id, before: before ?? null, after }],
    };
  }

  /** Regel für einen Absender: genaue Adresse vor Domain (auch Subdomains) */
  private senderRule(from: string): "immer" | "nie" | null {
    const addr = senderAddress(from);
    const rules = this.senders();
    const exact = rules.find((r) => r.pattern === addr);
    if (exact) return exact.verdict;
    const domain = addr.split("@")[1] ?? "";
    const hit = rules
      .filter(
        (r) =>
          !r.pattern.includes("@") && (domain === r.pattern || domain.endsWith(`.${r.pattern}`)),
      )
      .sort((a, b) => b.pattern.length - a.pattern.length)[0];
    return hit?.verdict ?? null;
  }

  private gmailRow(): AccountRow | undefined {
    return this.db.select().from(mailAccounts).where(eq(mailAccounts.kind, "gmail")).get();
  }

  /** Mit verbundenem Google-Konto gibt es ein Gmail-Postfach; ein anderes Konto beginnt von vorn */
  private ensureGmail(): AccountRow | null {
    const status = this.google.status();
    const row = this.gmailRow();
    if (!status.connected) return row ?? null;
    if (!row) {
      const id = newId();
      this.db
        .insert(mailAccounts)
        .values({ id, kind: "gmail", name: "Gmail", address: status.email })
        .run();
      return this.gmailRow() ?? null;
    }
    if (status.email && row.address !== status.email) {
      this.db.delete(mails).where(eq(mails.accountId, row.id)).run();
      this.db
        .update(mailAccounts)
        .set({ address: status.email, cursor: null, lastError: null })
        .where(eq(mailAccounts.id, row.id))
        .run();
      return this.gmailRow() ?? null;
    }
    return row;
  }

  private unreadBy(): Map<string, number> {
    const rows = this.db
      .select({ accountId: mails.accountId, n: count() })
      .from(mails)
      .where(eq(mails.read, false))
      .groupBy(mails.accountId)
      .all();
    return new Map(rows.map((r) => [r.accountId, r.n]));
  }

  accounts(): MailAccount[] {
    this.ensureGmail();
    const unread = this.unreadBy();
    const connected = this.google.status().connected;
    return this.db
      .select()
      .from(mailAccounts)
      .all()
      .map((a) => ({
        id: a.id,
        kind: a.kind,
        name: a.name,
        color: a.color ?? a.kind,
        address: a.address,
        include: a.include,
        access: a.access,
        connected: a.kind === "gmail" ? connected : false,
        unread: unread.get(a.id) ?? 0,
        lastFetchAt: a.lastFetchAt,
        lastError: a.lastError,
      }));
  }

  updateAccount(id: string, patch: { include?: boolean; access?: MailAccess }): MailAccount {
    const row = this.db.select().from(mailAccounts).where(eq(mailAccounts.id, id)).get();
    if (!row) throw new AppError(404, "Dieses Postfach gibt es nicht.");
    if (Object.keys(patch).length > 0)
      this.db.update(mailAccounts).set(patch).where(eq(mailAccounts.id, id)).run();
    const out = this.accounts().find((a) => a.id === id);
    if (!out) throw new AppError(404, "Dieses Postfach gibt es nicht.");
    return out;
  }

  /** Was die Assistentin im Gmail-Postfach darf (ohne Postfach-Eintrag: wie bisher lesen) */
  gmailAccess(): MailAccess {
    return this.gmailRow()?.access ?? "lesen";
  }

  list(opts: { accountId?: string; limit?: number } = {}): MailItem[] {
    return this.db
      .select()
      .from(mails)
      .where(opts.accountId ? eq(mails.accountId, opts.accountId) : undefined)
      .orderBy(desc(mails.date))
      .limit(Math.min(opts.limit ?? 100, 300))
      .all()
      .map(toItem);
  }

  private row(id: string): MailRow {
    const m = this.db.select().from(mails).where(eq(mails.id, id)).get();
    if (!m) throw new AppError(404, "Diese Mail gibt es hier nicht mehr.");
    return m;
  }

  /** Ungelesene Mails aus einbezogenen Postfächern (Zähler im Dock) */
  unreadCount(): number {
    const included = this.db
      .select({ id: mailAccounts.id })
      .from(mailAccounts)
      .where(eq(mailAccounts.include, true))
      .all()
      .map((a) => a.id);
    if (included.length === 0) return 0;
    return (
      this.db
        .select({ n: count() })
        .from(mails)
        .where(and(eq(mails.read, false), inArray(mails.accountId, included)))
        .get()?.n ?? 0
    );
  }

  /** Abgerufene Mail zu einer Gmail-ID (für Kurzfassung und Einstufung bei mail_lesen) */
  byExternal(externalId: string): MailItem | null {
    const m = this.db.select().from(mails).where(eq(mails.externalId, externalId)).get();
    return m ? toItem(m) : null;
  }

  setRead(id: string, read: boolean): MailItem {
    this.row(id);
    this.db.update(mails).set({ read }).where(eq(mails.id, id)).run();
    return toItem(this.row(id));
  }

  /** Mail zum Ansehen: Text frisch aus dem Postfach (wird nicht gespeichert), danach gilt sie als gelesen */
  async detail(id: string): Promise<MailDetail> {
    const m = this.row(id);
    const full = await this.gmail.read(m.externalId, 30_000);
    if (!m.read) this.db.update(mails).set({ read: true }).where(eq(mails.id, id)).run();
    return {
      ...toItem(m),
      read: true,
      to: full.to,
      text: full.text,
      attachments: full.attachments,
      truncated: full.truncated,
      proposals: this.proposals?.forMail(m.id) ?? [],
    };
  }

  /** Neue Mails abrufen. Läuft schon ein Abruf, wird auf ihn gewartet; ohne `force` höchstens einmal pro Minute. */
  sync(opts: { force?: boolean } = {}): Promise<number> {
    if (this.running) return this.running;
    if (!opts.force && Date.now() - this.lastRun < MIN_GAP_MS) return Promise.resolve(0);
    this.lastRun = Date.now();
    this.running = this.syncGmail().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncGmail(): Promise<number> {
    const acc = this.ensureGmail();
    if (!acc || !this.google.status().connected) return 0;
    try {
      const added = acc.cursor ? await this.fromHistory(acc) : await this.first(acc);
      this.db
        .update(mailAccounts)
        .set({ lastFetchAt: nowIso(), lastError: null })
        .where(eq(mailAccounts.id, acc.id))
        .run();
      await this.classifyPending();
      return added;
    } catch (e) {
      this.db
        .update(mailAccounts)
        .set({ lastError: e instanceof Error ? e.message : "Abruf fehlgeschlagen" })
        .where(eq(mailAccounts.id, acc.id))
        .run();
      throw e;
    }
  }

  private setCursor(acc: AccountRow, cursor: string) {
    this.db.update(mailAccounts).set({ cursor }).where(eq(mailAccounts.id, acc.id)).run();
  }

  /** Erstabruf (oder nach zu altem Stand): Posteingang der letzten Tage, höchstens MAX_PER_RUN */
  private async first(
    acc: AccountRow,
    query = `newer_than:${FIRST_DAYS}d`,
    notify = false,
  ): Promise<number> {
    const { historyId } = await this.gmail.profile();
    const ids = await this.gmail.inboxIds(query, MAX_PER_RUN);
    let added = 0;
    for (const id of ids) if (await this.store(acc, id, notify)) added++;
    this.setCursor(acc, historyId);
    return added;
  }

  /** Folgeabruf über den Verlauf; bei mehr als MAX_PER_RUN geht es beim nächsten Lauf weiter */
  private async fromHistory(acc: AccountRow): Promise<number> {
    const cursor = acc.cursor ?? "";
    let added = 0;
    let handled = 0;
    let next = cursor;
    let pageToken: string | undefined;
    try {
      do {
        const page = await this.gmail.history(cursor, pageToken);
        // Einträge immer ganz abarbeiten, damit der Cursor auf einer Eintragsgrenze steht
        const groups = new Map<string, typeof page.added>();
        for (const a of page.added)
          groups.set(a.historyId, [...(groups.get(a.historyId) ?? []), a]);
        for (const [hid, items] of groups) {
          if (handled >= MAX_PER_RUN) {
            this.setCursor(acc, next);
            return added;
          }
          for (const a of items) {
            if (!a.labels.includes("INBOX") || a.labels.some((l) => SKIP_LABELS.includes(l)))
              continue;
            handled++;
            if (await this.store(acc, a.id, true)) added++;
          }
          next = hid;
        }
        pageToken = page.nextPageToken;
        if (!pageToken) next = page.historyId;
      } while (pageToken);
    } catch (e) {
      // Zu alter Stand: nach Datum seit dem letzten Abruf nachholen
      if (e instanceof GoogleError && e.status === 404) {
        const since = acc.lastFetchAt
          ? Math.floor(Date.parse(acc.lastFetchAt) / 1000) - 3600
          : Math.floor(Date.now() / 1000) - FIRST_DAYS * 86_400;
        return this.first(acc, `after:${since}`, true);
      }
      throw e;
    }
    this.setCursor(acc, next);
    return added;
  }

  /**
   * Kurzfassung und Einstufung für noch offene Mails (höchstens MAX_PER_RUN je Lauf). Was das Modell sieht,
   * hängt vom Zugriff des Postfachs ab; die Absender-Liste entscheidet vor dem Modell über „wichtig“.
   */
  async classifyPending(): Promise<number> {
    if (!this.classifier) return 0;
    const accounts = new Map(
      this.db
        .select()
        .from(mailAccounts)
        .all()
        .map((a) => [a.id, a]),
    );
    const open = this.db
      .select()
      .from(mails)
      .where(eq(mails.aiState, "offen"))
      .orderBy(desc(mails.date))
      .limit(MAX_PER_RUN)
      .all();
    let done = 0;
    for (const m of open) {
      const acc = accounts.get(m.accountId);
      const set = (patch: Partial<MailRow>) =>
        this.db.update(mails).set(patch).where(eq(mails.id, m.id)).run();
      if (!acc?.include || acc.access === "nichts") {
        set({ aiState: "aus", pushState: m.pushState === "wartet" ? "nie" : m.pushState });
        continue;
      }
      let text: string | undefined;
      if (acc.access === "lesen") {
        try {
          text = (await this.gmail.read(m.externalId, 20_000)).text;
        } catch (e) {
          // inzwischen privat markiert oder gelöscht: nichts an das Modell
          if (e instanceof AppError || (e instanceof GoogleError && e.status === 404)) {
            set({ aiState: "aus", pushState: "nie" });
            continue;
          }
          throw e;
        }
      }
      try {
        const v = await this.classifier.classify({
          from: m.from,
          subject: m.subject,
          date: m.date,
          text,
        });
        const rule = this.senderRule(m.from);
        const important = rule ? rule === "immer" : v.important;
        set({
          aiState: "fertig",
          summary: v.summary || null,
          important,
          reason: rule
            ? rule === "immer"
              ? "Absender steht auf „immer wichtig“."
              : "Absender steht auf „nie wichtig“."
            : v.reason || null,
          importantBy: rule ? "liste" : "modell",
          pushState: m.pushState === "wartet" && !important ? "nie" : m.pushState,
        });
        // Vorschläge nur mit gelesenem Text und nicht von „nie wichtig“
        if (acc.access === "lesen" && rule !== "nie" && this.proposals)
          this.proposals.replaceFor(
            m.id,
            v.proposals,
            m,
            mailSource({ from: m.from, subject: m.subject, date: m.date, text }),
          );
        done++;
      } catch (e) {
        console.error("Mail-Kurzfassung:", e instanceof Error ? e.message : e);
        set({ aiState: "fehler", pushState: m.pushState === "wartet" ? "nie" : m.pushState });
      }
    }
    return done;
  }

  /** Wichtige neue Mails, die noch auf Push warten (aus einbezogenen Postfächern); zu alte verfallen */
  pendingPush(now = new Date()): MailItem[] {
    const cutoff = new Date(now.getTime() - PUSH_MAX_AGE_MS).toISOString();
    this.db
      .update(mails)
      .set({ pushState: "nie" })
      .where(and(eq(mails.pushState, "wartet"), lt(mails.createdAt, cutoff)))
      .run();
    const included = new Set(
      this.db
        .select({ id: mailAccounts.id })
        .from(mailAccounts)
        .where(eq(mailAccounts.include, true))
        .all()
        .map((a) => a.id),
    );
    return this.db
      .select()
      .from(mails)
      .where(and(eq(mails.pushState, "wartet"), eq(mails.important, true), eq(mails.read, false)))
      .orderBy(mails.date)
      .all()
      .filter((m) => included.has(m.accountId))
      .map(toItem);
  }

  markPushed(ids: string[]) {
    if (ids.length > 0)
      this.db.update(mails).set({ pushState: "gesendet" }).where(inArray(mails.id, ids)).run();
  }

  /** Eine Mail übernehmen (nur Kopfdaten). Private und aussortierte Mails bleiben draußen. */
  private async store(acc: AccountRow, externalId: string, notify = false): Promise<boolean> {
    const exists = this.db
      .select({ id: mails.id })
      .from(mails)
      .where(and(eq(mails.accountId, acc.id), eq(mails.externalId, externalId)))
      .get();
    if (exists) return false;
    let head: Awaited<ReturnType<GmailService["head"]>>;
    try {
      head = await this.gmail.head(externalId);
    } catch (e) {
      // inzwischen gelöscht: überspringen
      if (e instanceof GoogleError && e.status === 404) return false;
      throw e;
    }
    if (!head || head.labels.some((l) => SKIP_LABELS.includes(l))) return false;
    this.db
      .insert(mails)
      .values({
        id: newId(),
        accountId: acc.id,
        externalId,
        threadId: head.threadId,
        from: head.from.slice(0, 300),
        subject: head.subject.slice(0, 300),
        date: head.date || nowIso(),
        read: !head.labels.includes("UNREAD"),
        // Push nur für neu eingegangene, ungelesene Mails, nie aus dem Erstabruf
        pushState: notify && head.labels.includes("UNREAD") ? "wartet" : "nie",
      })
      .onConflictDoNothing()
      .run();
    return true;
  }
}
