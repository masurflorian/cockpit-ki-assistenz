import { AppError } from "../lib/errors.js";
import type { GoogleClient } from "./client.js";

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
/** Mails mit diesem Gmail-Label sieht die Assistentin nie (Schutzfilter für Sensibles). */
export const PRIVATE_LABEL = "Cockpit-privat";
const LABEL_TTL_MS = 5 * 60_000;

interface Part {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  parts?: Part[];
}
interface Message {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: Part & { headers?: { name: string; value: string }[] };
}

export interface MailSummary {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface MailHead extends MailSummary {
  labels: string[];
  /** https-Link zum Abbestellen aus dem Kopf „List-Unsubscribe“ (wird nie von Cockpit aufgerufen) */
  unsubscribe: string | null;
}

export const GMAIL_MODIFY = "https://www.googleapis.com/auth/gmail.modify";

/** Nur https-Links aus List-Unsubscribe (mailto und http fallen weg) */
export function unsubscribeLink(header: string): string | null {
  for (const m of header.matchAll(/<([^>]+)>/g)) {
    const url = (m[1] ?? "").trim();
    try {
      if (new URL(url).protocol === "https:") return url;
    } catch {
      // kein gültiger Link
    }
  }
  return null;
}

export interface HistoryPage {
  /** Neue Mails in der Reihenfolge der Verlaufseinträge, mit der ID des jeweiligen Eintrags */
  added: { historyId: string; id: string; labels: string[] }[];
  historyId: string;
  nextPageToken?: string;
}

export interface MailFull extends MailSummary {
  to: string;
  text: string;
  attachments: string[];
  truncated: boolean;
}

const decode = (data: string) => Buffer.from(data, "base64url").toString("utf8");

/** HTML in lesbaren Text umwandeln (ohne Bibliothek: Skripte/Styles raus, Absätze erhalten). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function collect(
  part: Part | undefined,
  out: { plain: string[]; html: string[]; files: string[] },
) {
  if (!part) return;
  if (part.filename) out.files.push(part.filename);
  else if (part.mimeType === "text/plain" && part.body?.data)
    out.plain.push(decode(part.body.data));
  else if (part.mimeType === "text/html" && part.body?.data) out.html.push(decode(part.body.data));
  for (const p of part.parts ?? []) collect(p, out);
}

const header = (m: Message, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

const mimeWord = (s: string) =>
  /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;

export class GmailService {
  private labelCache: { at: number; privateIds: Set<string> } | null = null;

  constructor(private readonly google: GoogleClient) {}

  private async privateLabelIds(): Promise<Set<string>> {
    if (this.labelCache && Date.now() - this.labelCache.at < LABEL_TTL_MS)
      return this.labelCache.privateIds;
    const res = await this.google.api<{ labels?: { id: string; name: string }[] }>(
      `${BASE}/labels`,
    );
    const privateIds = new Set(
      (res.labels ?? [])
        .filter((l) => l.name.toLowerCase() === PRIVATE_LABEL.toLowerCase())
        .map((l) => l.id),
    );
    this.labelCache = { at: Date.now(), privateIds };
    return privateIds;
  }

  private summary(m: Message): MailSummary {
    return {
      id: m.id,
      threadId: m.threadId ?? m.id,
      from: header(m, "From"),
      subject: header(m, "Subject") || "(ohne Betreff)",
      date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : header(m, "Date"),
      snippet: m.snippet ?? "",
    };
  }

  private async fetchMessage(id: string, format: "metadata" | "full"): Promise<Message> {
    const q =
      format === "metadata"
        ? "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe"
        : "?format=full";
    return this.google.api<Message>(`${BASE}/messages/${encodeURIComponent(id)}${q}`);
  }

  /** Adresse und aktueller Verlaufsstand des Postfachs */
  async profile(): Promise<{ email: string; historyId: string }> {
    const p = await this.google.api<{ emailAddress?: string; historyId?: string }>(
      `${BASE}/profile`,
    );
    return { email: p.emailAddress ?? "", historyId: String(p.historyId ?? "") };
  }

  /** Neu eingegangene Mails im Posteingang seit `startHistoryId` (Google antwortet 404, wenn der Stand zu alt ist). */
  async history(startHistoryId: string, pageToken?: string): Promise<HistoryPage> {
    const params = new URLSearchParams({
      startHistoryId,
      historyTypes: "messageAdded",
      labelId: "INBOX",
      maxResults: "100",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await this.google.api<{
      history?: {
        id: string;
        messagesAdded?: { message: { id: string; labelIds?: string[] } }[];
      }[];
      historyId?: string;
      nextPageToken?: string;
    }>(`${BASE}/history?${params}`);
    const added = (res.history ?? []).flatMap((h) =>
      (h.messagesAdded ?? []).map((a) => ({
        historyId: String(h.id),
        id: a.message.id,
        labels: a.message.labelIds ?? [],
      })),
    );
    return {
      added,
      historyId: String(res.historyId ?? startHistoryId),
      nextPageToken: res.nextPageToken,
    };
  }

  /** IDs im Posteingang zu einer Suche, neueste zuerst (ohne die als privat markierten) */
  async inboxIds(query: string, max: number): Promise<string[]> {
    const params = new URLSearchParams({
      q: `in:inbox ${query} -label:${PRIVATE_LABEL.toLowerCase()}`,
      maxResults: String(Math.min(Math.max(max, 1), 100)),
    });
    const list = await this.google.api<{ messages?: { id: string }[] }>(
      `${BASE}/messages?${params}`,
    );
    return (list.messages ?? []).map((m) => m.id);
  }

  /** Alle IDs zu einer Suche (seitenweise), höchstens `max`; private bleiben draußen */
  async allIds(query: string, max: number): Promise<{ ids: string[]; capped: boolean }> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `${query} -label:${PRIVATE_LABEL.toLowerCase()}`,
        maxResults: "500",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const res = await this.google.api<{ messages?: { id: string }[]; nextPageToken?: string }>(
        `${BASE}/messages?${params}`,
      );
      for (const m of res.messages ?? []) ids.push(m.id);
      pageToken = res.nextPageToken;
    } while (pageToken && ids.length < max);
    return { ids: ids.slice(0, max), capped: ids.length > max || Boolean(pageToken) };
  }

  /** Labels für viele Mails ändern (Archivieren = INBOX entfernen), in Stapeln zu 1000 */
  async modifyLabels(ids: string[], change: { add?: string[]; remove?: string[] }): Promise<void> {
    for (let i = 0; i < ids.length; i += 1000) {
      await this.google.api(`${BASE}/messages/batchModify`, {
        method: "POST",
        body: {
          ids: ids.slice(i, i + 1000),
          addLabelIds: change.add ?? [],
          removeLabelIds: change.remove ?? [],
        },
      });
    }
  }

  /** Kopfdaten einer Mail; null, wenn sie als privat markiert ist */
  async head(id: string): Promise<MailHead | null> {
    const m = await this.fetchMessage(id, "metadata");
    const blocked = await this.privateLabelIds();
    if (m.labelIds?.some((l) => blocked.has(l))) return null;
    return {
      ...this.summary(m),
      labels: m.labelIds ?? [],
      unsubscribe: unsubscribeLink(header(m, "List-Unsubscribe")),
    };
  }

  /** Mails suchen (Gmail-Suchsyntax). Als privat markierte Mails werden schon in der Suche ausgeschlossen. */
  async search(query: string, max = 10): Promise<MailSummary[]> {
    const q = `${query} -label:${PRIVATE_LABEL.toLowerCase()}`.trim();
    const params = new URLSearchParams({ q, maxResults: String(Math.min(Math.max(max, 1), 25)) });
    const list = await this.google.api<{ messages?: { id: string }[] }>(
      `${BASE}/messages?${params}`,
    );
    const blocked = await this.privateLabelIds();
    const out: MailSummary[] = [];
    for (const { id } of list.messages ?? []) {
      const m = await this.fetchMessage(id, "metadata");
      if (m.labelIds?.some((l) => blocked.has(l))) continue;
      out.push(this.summary(m));
    }
    return out;
  }

  /** Eine Mail mit Text lesen (HTML wird in Text umgewandelt, Anhänge nur als Namen). */
  async read(id: string, maxChars = 6000): Promise<MailFull> {
    const m = await this.fetchMessage(id, "full");
    const blocked = await this.privateLabelIds();
    if (m.labelIds?.some((l) => blocked.has(l))) {
      throw new AppError(
        403,
        `Diese Mail trägt das Label „${PRIVATE_LABEL}“ und ist für die Assistentin gesperrt.`,
      );
    }
    const parts = { plain: [] as string[], html: [] as string[], files: [] as string[] };
    collect(m.payload, parts);
    const text = (parts.plain.join("\n\n") || htmlToText(parts.html.join("\n"))).trim();
    return {
      ...this.summary(m),
      to: header(m, "To"),
      text: text.slice(0, maxChars),
      attachments: parts.files,
      truncated: text.length > maxChars,
    };
  }

  /** Neue Mails im Hauptposteingang (ohne Werbung/Social), mit Text, für das Tagesbriefing. */
  async digest(max = 15, maxChars = 2500): Promise<MailFull[]> {
    const found = await this.search("in:inbox category:primary newer_than:1d", max);
    const out: MailFull[] = [];
    for (const s of found) {
      try {
        out.push(await this.read(s.id, maxChars));
      } catch {
        // gesperrte oder nicht lesbare Mail überspringen
      }
    }
    return out;
  }

  /** Entwurf in Gmail anlegen (kein Senden). Bei einer Antwort wird der Verlauf übernommen. */
  async createDraft(input: {
    to: string;
    subject: string;
    text: string;
    replyToId?: string;
  }): Promise<{ draftId: string; threadId: string | null }> {
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(input.to.replace(/^.*<([^>]+)>$/, "$1").trim())) {
      throw new AppError(400, "Die Empfängeradresse sieht nicht gültig aus.");
    }
    let threadId: string | undefined;
    let subject = input.subject.trim();
    const extra: string[] = [];
    if (input.replyToId) {
      const orig = await this.fetchMessage(input.replyToId, "metadata");
      threadId = orig.threadId;
      const messageId = header(orig, "Message-ID");
      if (messageId) extra.push(`In-Reply-To: ${messageId}`, `References: ${messageId}`);
      if (!/^re:/i.test(subject)) subject = `Re: ${subject}`;
    }
    const body = Buffer.from(input.text, "utf8")
      .toString("base64")
      .replace(/(.{76})/g, "$1\r\n");
    const raw = [
      `To: ${input.to.replace(/[\r\n]/g, " ")}`,
      `Subject: ${mimeWord(subject.replace(/[\r\n]/g, " "))}`,
      ...extra,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      body,
    ].join("\r\n");
    const res = await this.google.api<{ id: string; message?: { threadId?: string } }>(
      `${BASE}/drafts`,
      {
        method: "POST",
        body: {
          message: {
            raw: Buffer.from(raw, "utf8").toString("base64url"),
            ...(threadId ? { threadId } : {}),
          },
        },
      },
    );
    return { draftId: res.id, threadId: res.message?.threadId ?? threadId ?? null };
  }
}
