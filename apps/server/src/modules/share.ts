import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, lt } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { sharedItems } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { type HeicConverter, heifConvert, isHeic } from "../lib/heic.js";
import type { Transcriber } from "../lib/stt.js";
import { newId } from "../lib/tx.js";
import { getSetting, setSetting } from "../settings.js";
import type { DocumentService, Upload } from "./documents.js";
import type { PushService } from "./push.js";

export type SharedItem = typeof sharedItems.$inferSelect;

/** Längster gespeicherter Text (Rest wird abgeschnitten) */
export const MAX_SHARED_TEXT = 20_000;
/** Geöffnete Einträge werden nach so vielen Tagen gelöscht, offene nach doppelt so vielen */
const KEEP_DAYS = 30;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const DOC_TYPES = new Set(["image/jpeg", "image/png", "application/pdf"]);
const URL_ONLY = /^https?:\/\/\S+$/i;
const AUDIO_EXT = /\.(opus|ogg|oga|m4a|mp3|wav|aac|amr|caf|mp4)$/i;
/** Weitergeleitete Sprachnachrichten: höchstens so groß (WhatsApp: rund 1 MB je 5 Minuten) */
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;

const isAudio = (u: Upload) => /^audio\//i.test(u.type) || AUDIO_EXT.test(u.name);
const isHtml = (u: Upload) => /^text\/html/i.test(u.type) || /\.html?$/i.test(u.name);

/** Typ für die Spracherkennung (fehlt bei geteilten Dateien oft) */
function audioType(u: Upload): string {
  if (/^audio\//i.test(u.type)) return u.type;
  const ext = AUDIO_EXT.exec(u.name)?.[1]?.toLowerCase();
  return ext === "m4a" || ext === "mp4" || ext === "aac"
    ? "audio/mp4"
    : ext === "wav"
      ? "audio/wav"
      : "audio/ogg";
}

/** Webseite als Datei (Chrome, Safari): Adresse aus canonical/og:url, sonst der Seitentitel */
function linkOfHtml(u: Upload): string | null {
  const s = new TextDecoder("utf-8", { fatal: false }).decode(u.data.slice(0, 2_000_000));
  const url =
    /<link[^>]+rel=["']canonical["'][^>]*href=["'](https?:\/\/[^"']+)/i.exec(s)?.[1] ??
    /<meta[^>]+property=["']og:url["'][^>]*content=["'](https?:\/\/[^"']+)/i.exec(s)?.[1];
  return url ?? null;
}

/** Safari-Webarchiv (binäre plist): die erste Adresse darin ist die Seite */
function linkOfBinary(u: Upload): string | null {
  const s = new TextDecoder("latin1").decode(u.data.slice(0, 200_000));
  return /https?:\/\/[\x21-\x7e]+/.exec(s)?.[0] ?? null;
}

/** Ein Teil vom Kurzbefehl: Text oder Datei (iOS schickt auch Links und Text oft als Datei) */
export type SharePart = string | Upload;

/** Text aus einer Textdatei oder einem Safari-Link (.webloc: XML mit <string>URL</string>) */
function textOfFile(u: Upload): string | null {
  if (u.data.byteLength > MAX_SHARED_TEXT * 4) return null;
  const s = new TextDecoder("utf-8", { fatal: false }).decode(u.data);
  if (/^\s*<\?xml|<plist/i.test(s)) {
    const m = /<string>(https?:\/\/[^<]+)<\/string>/i.exec(s);
    return m?.[1] ?? null;
  }
  // Binärdaten (Steuerzeichen außer Zeilenumbruch und Tab) sind kein Text
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 9 || (c > 13 && c < 32)) return null;
  }
  return s;
}

/**
 * Eingang „Teilen“: Der Kurzbefehl am iPhone schickt Text, Links, Fotos oder PDFs mit einem eigenen Schlüssel.
 * Fotos/PDFs landen in der Ablage, Text und Links hier; die App hängt den neuesten offenen Eintrag an den Chat.
 * Inhalt ist fremder Text: die Assistentin liest ihn nur über `geteiltes_lesen` (zählt wie Mails).
 */
export class ShareService {
  constructor(
    private readonly db: Db,
    private readonly documents: DocumentService,
    private readonly push: PushService,
    private readonly transcriber: Transcriber,
    private readonly heic: HeicConverter = heifConvert,
  ) {}

  status() {
    const s = getSetting(this.db, "share");
    return { configured: Boolean(s.tokenHash), createdAt: s.createdAt };
  }

  /** Neuer Schlüssel (ersetzt den alten); nur jetzt im Klartext sichtbar */
  createToken(now = new Date()): string {
    const token = randomBytes(24).toString("base64url");
    setSetting(this.db, "share", { tokenHash: sha(token), createdAt: now.toISOString() });
    return token;
  }

  revokeToken() {
    setSetting(this.db, "share", { tokenHash: null, createdAt: null });
  }

  /** Schlüssel prüfen (zeitkonstant); ohne eingerichteten Schlüssel ist der Eingang zu */
  checkToken(token: string | undefined | null): boolean {
    const stored = getSetting(this.db, "share").tokenHash;
    if (!stored || !token) return false;
    const a = Buffer.from(sha(token.trim()), "hex");
    const b = Buffer.from(stored, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /**
   * Nimmt alles an, was der Kurzbefehl schickt: Fotos (auch HEIC) und PDFs zusammen werden EIN Dokument
   * (wie beim Plus-Menü), Sprachnachrichten werden lokal abgeschrieben, Text und Links bleiben Text.
   */
  async add(parts: SharePart[], title?: string): Promise<SharedItem[]> {
    const texts: string[] = [];
    const files: Upload[] = [];
    const audios: Upload[] = [];
    for (const p of parts) {
      if (typeof p === "string") {
        if (p.trim()) texts.push(p.trim());
      } else if (DOC_TYPES.has(p.type)) files.push(p);
      else if (isHeic(p.name, p.type))
        files.push({
          name: p.name.replace(/\.hei[cf]$/i, ".jpg"),
          type: "image/jpeg",
          data: await this.heic(p.data),
        });
      else if (isAudio(p)) audios.push(p);
      else if (isHtml(p)) {
        const url = linkOfHtml(p);
        if (url) texts.push(url);
        else
          throw new AppError(
            400,
            "Aus der Webseite ließ sich kein Link lesen. Bitte den Link teilen.",
          );
      } else if (/\.webarchive$/i.test(p.name)) {
        const url = linkOfBinary(p);
        if (url) texts.push(url);
      } else {
        const t = textOfFile(p);
        if (t?.trim()) texts.push(t.trim());
        else if (/^image\//.test(p.type))
          throw new AppError(400, "Dieses Bildformat geht nicht. Fotos, PNG und PDF gehen.");
        else
          throw new AppError(
            400,
            `„${p.name}“ ist weder Text, Link, Foto, PDF noch Sprachnachricht`,
          );
      }
    }
    if (texts.length === 0 && files.length === 0 && audios.length === 0)
      throw new AppError(400, "Nichts zum Teilen erhalten");

    const created: SharedItem[] = [];
    if (files.length > 0) {
      let doc: { id: string; name: string };
      try {
        doc = await this.documents.create(files, title?.trim() ? { name: title.trim() } : {});
      } catch (e) {
        // Schon in der Ablage: auf das vorhandene Dokument verweisen
        const twin =
          e instanceof AppError ? (e.details?.duplicateOf as typeof doc | undefined) : undefined;
        if (!twin) throw e;
        doc = twin;
      }
      created.push(this.insert({ kind: "datei", title: doc.name, documentId: doc.id }));
    }
    for (const a of audios) {
      if (a.data.byteLength > MAX_AUDIO_BYTES)
        throw new AppError(400, "Die Sprachnachricht ist zu groß (höchstens rund 10 Minuten)");
      // Audio geht nur durch die lokale Spracherkennung und wird nicht gespeichert
      const { text, audioSeconds } = await this.transcriber.transcribe(a.data, audioType(a));
      if (!text.trim()) throw new AppError(400, "In der Sprachnachricht war nichts zu verstehen");
      const min = audioSeconds ? Math.max(1, Math.round(audioSeconds / 60)) : null;
      created.push(
        this.insert({
          kind: "sprache",
          title: title?.trim().slice(0, 200) || `Sprachnachricht${min ? ` (${min} Min.)` : ""}`,
          text: text.trim().slice(0, MAX_SHARED_TEXT),
        }),
      );
    }
    if (texts.length > 0) created.push(this.insert(this.textItem(texts, title)));
    this.cleanup();
    await this.notify(created);
    return created;
  }

  /** Text oder Link; ein einzelner Link mit kurzem Begleittext (z. B. Seitentitel aus Chrome) bleibt ein Link */
  private textItem(texts: string[], title?: string): Omit<typeof sharedItems.$inferInsert, "id"> {
    const all = texts.join("\n\n").slice(0, MAX_SHARED_TEXT);
    const urls = [...new Set(all.match(/https?:\/\/\S+/g) ?? [])];
    const rest = all.replace(/https?:\/\/\S+/g, "").trim();
    const given = title?.trim().slice(0, 200);
    if (urls.length === 1 && rest.length <= 300 && !rest.includes("\n")) {
      const url = urls[0] as string;
      let host: string | null = null;
      try {
        host = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        // kein gültiger Link: dann eben ohne Host
      }
      return { kind: "link", title: given || rest || host, text: null, url };
    }
    return {
      kind: "text",
      title: given || all.split("\n")[0]?.slice(0, 80) || null,
      text: all,
      url: urls[0] ?? null,
    };
  }

  private insert(v: Omit<typeof sharedItems.$inferInsert, "id">): SharedItem {
    return this.db
      .insert(sharedItems)
      .values({ id: newId(), ...v })
      .returning()
      .get();
  }

  private async notify(items: SharedItem[]) {
    const hide = getSetting(this.db, "notifications").hideContent;
    const name = getSetting(this.db, "assistant").name;
    const what = items
      .map((i) => i.title)
      .filter(Boolean)
      .join(", ");
    try {
      await this.push.send({
        title: `Bei ${name} angekommen`,
        body: hide || !what ? "Öffne Cockpit, um es zu besprechen." : what,
        url: "/",
        tag: "geteilt",
      });
    } catch {
      // ohne Push-Gerät oder Schlüssel: kein Problem, die App zeigt es beim Öffnen
    }
  }

  /** Noch nicht in der App angehängt, neueste zuerst */
  open(): SharedItem[] {
    return this.db
      .select()
      .from(sharedItems)
      .where(isNull(sharedItems.openedAt))
      .orderBy(desc(sharedItems.createdAt))
      .limit(20)
      .all();
  }

  get(id: string): SharedItem | undefined {
    return this.db.select().from(sharedItems).where(eq(sharedItems.id, id)).get();
  }

  markOpened(id: string, now = new Date()): SharedItem {
    const row = this.db
      .update(sharedItems)
      .set({ openedAt: now.toISOString() })
      .where(eq(sharedItems.id, id))
      .returning()
      .get();
    if (!row) throw new AppError(404, "Nicht gefunden");
    return row;
  }

  private cleanup(now = new Date()) {
    const day = 86_400_000;
    const opened = new Date(now.getTime() - KEEP_DAYS * day).toISOString();
    const any = new Date(now.getTime() - 2 * KEEP_DAYS * day).toISOString();
    this.db.delete(sharedItems).where(lt(sharedItems.openedAt, opened)).run();
    this.db
      .delete(sharedItems)
      .where(and(isNull(sharedItems.openedAt), lt(sharedItems.createdAt, any)))
      .run();
  }
}
