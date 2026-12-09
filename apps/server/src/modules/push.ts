import { desc, eq } from "drizzle-orm";
import * as webpushModule from "web-push";
import type { Db } from "../db/index.js";
import { pushSubscriptions } from "../db/schema.js";
import { AppError, notFound } from "../lib/errors.js";
import { decrypt, encrypt } from "../lib/secrets.js";
import { nowIso } from "../lib/time.js";
import { newId } from "../lib/tx.js";
import { getSetting, setSetting } from "../settings.js";

// web-push ist ein CommonJS-Paket: je nach Laufzeit liegt die API unter „default“ oder direkt am Modul
const webpush: typeof webpushModule =
  (webpushModule as unknown as { default?: typeof webpushModule }).default ?? webpushModule;

export interface PushPayload {
  title: string;
  body: string;
  /** Seite, die beim Antippen öffnet (z. B. „/vertraege“) */
  url?: string;
  /** Meldungen mit gleichem Tag ersetzen sich */
  tag?: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Vapid {
  subject: string;
  publicKey: string;
  privateKey: string;
}

/** Verschickt eine Meldung an ein Gerät. Gibt den Antwortcode des Push-Dienstes zurück (404/410 = Abo ungültig). */
export interface PushSender {
  send(target: PushTarget, payload: string, vapid: Vapid): Promise<{ status: number }>;
}

export const webPushSender: PushSender = {
  async send(target, payload, vapid) {
    try {
      const res = await webpush.sendNotification(target, payload, {
        vapidDetails: vapid,
        TTL: 60 * 60,
        urgency: "normal",
        timeout: 15_000,
      });
      return { status: res.statusCode };
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (typeof status === "number") return { status };
      throw e;
    }
  },
};

/** Nur die Push-Dienste der Hersteller sind erlaubt: der Server schickt nie an beliebige Adressen. */
const ALLOWED_HOSTS = [
  /(^|\.)push\.apple\.com$/,
  /(^|\.)googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && ALLOWED_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export interface PushDevice {
  id: string;
  label: string;
  createdAt: string;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export class PushService {
  constructor(
    private readonly db: Db,
    private readonly secretKey: string | undefined,
    private readonly sender: PushSender,
    private readonly subject = "mailto:cockpit@example.org",
  ) {}

  /** Ohne `COCKPIT_SECRET_KEY` gibt es keine Benachrichtigungen (der private Schlüssel wird verschlüsselt abgelegt). */
  get configured(): boolean {
    return Boolean(this.secretKey);
  }

  private keys(): { publicKey: string; privateKey: string } {
    if (!this.secretKey)
      throw new AppError(
        503,
        "Benachrichtigungen sind nicht eingerichtet (COCKPIT_SECRET_KEY fehlt)",
      );
    const stored = getSetting(this.db, "push");
    if (stored) {
      return {
        publicKey: stored.publicKey,
        privateKey: decrypt(stored.privateKeyEnc, this.secretKey),
      };
    }
    const fresh = webpush.generateVAPIDKeys();
    setSetting(this.db, "push", {
      publicKey: fresh.publicKey,
      privateKeyEnc: encrypt(fresh.privateKey, this.secretKey),
    });
    return fresh;
  }

  publicKey(): string {
    return this.keys().publicKey;
  }

  list(): PushDevice[] {
    return this.db
      .select()
      .from(pushSubscriptions)
      .orderBy(desc(pushSubscriptions.createdAt))
      .all()
      .map((r) => ({
        id: r.id,
        label: r.label,
        createdAt: r.createdAt,
        lastSuccessAt: r.lastSuccessAt,
        lastError: r.lastError,
      }));
  }

  /** Gerät anmelden (dieselbe Adresse ersetzt den alten Eintrag). */
  subscribe(target: PushTarget, label: string): PushDevice {
    if (!isPushEndpoint(target.endpoint)) {
      throw new AppError(400, "Das ist keine gültige Adresse eines Push-Dienstes");
    }
    this.keys(); // Schlüssel sicherstellen
    const existing = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, target.endpoint))
      .get();
    const id = existing?.id ?? newId();
    const values = {
      id,
      endpoint: target.endpoint,
      p256dh: target.keys.p256dh,
      auth: target.keys.auth,
      label: label.slice(0, 80) || "Gerät",
      failures: 0,
      lastError: null,
    };
    this.db
      .insert(pushSubscriptions)
      .values(values)
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values })
      .run();
    return this.list().find((d) => d.id === id) as PushDevice;
  }

  remove(id: string): void {
    const row = this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, id)).get();
    if (!row) throw notFound("Gerät");
    this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id)).run();
  }

  /**
   * Meldung an alle Geräte (oder eines). Ungültige Abos (404/410) werden entfernt. Jede Nachricht trägt Titel
   * und Text: iOS verlangt für jede Push-Nachricht eine sichtbare Meldung.
   */
  async send(
    payload: PushPayload,
    only?: string,
  ): Promise<{ sent: number; removed: number; failed: number }> {
    const { publicKey, privateKey } = this.keys();
    const vapid = { subject: this.subject, publicKey, privateKey };
    const rows = this.db
      .select()
      .from(pushSubscriptions)
      .all()
      .filter((r) => !only || r.id === only);
    const body = JSON.stringify({ ...payload, url: payload.url ?? "/" });
    let sent = 0;
    let removed = 0;
    let failed = 0;
    for (const r of rows) {
      try {
        const { status } = await this.sender.send(
          { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
          body,
          vapid,
        );
        if (status >= 200 && status < 300) {
          sent++;
          this.db
            .update(pushSubscriptions)
            .set({ lastSuccessAt: nowIso(), lastError: null, failures: 0 })
            .where(eq(pushSubscriptions.id, r.id))
            .run();
        } else if (status === 404 || status === 410) {
          removed++;
          this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, r.id)).run();
        } else {
          failed++;
          this.fail(r.id, r.failures, `Push-Dienst antwortet mit ${status}`);
        }
      } catch (e) {
        failed++;
        this.fail(
          r.id,
          r.failures,
          e instanceof Error ? e.message.slice(0, 200) : "Fehler beim Senden",
        );
      }
    }
    return { sent, removed, failed };
  }

  private fail(id: string, failures: number, message: string) {
    this.db
      .update(pushSubscriptions)
      .set({ failures: failures + 1, lastError: message })
      .where(eq(pushSubscriptions.id, id))
      .run();
  }
}
