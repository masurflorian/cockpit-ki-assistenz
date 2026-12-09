import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { googleAuth } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { decrypt, encrypt } from "../lib/secrets.js";
import { nowIso } from "../lib/time.js";

/**
 * Schmale Berechtigungen: andere Kalender nur lesen, nur den selbst angelegten Kalender „Cockpit“
 * verwalten, Mails lesen und Entwürfe verwalten (Google kennt keine reine Entwurfs-Berechtigung).
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.app.created",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  // Etappe 8d: Archivieren beim Aufräumen (Label „Posteingang“ entfernen); gelöscht wird nie
  "https://www.googleapis.com/auth/gmail.modify",
];

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export class GoogleError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  redirectUri: string;
}

type GoogleConfig = Pick<
  Config,
  "googleClientId" | "googleClientSecret" | "googleRedirectUri" | "secretKey"
>;

export class GoogleClient {
  private readonly fetcher: typeof fetch;
  private readonly states = new Map<string, number>();

  constructor(
    private readonly config: GoogleConfig,
    private readonly db: Db,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? fetch;
  }

  get configured(): boolean {
    return Boolean(
      this.config.googleClientId && this.config.googleClientSecret && this.config.secretKey,
    );
  }

  private secrets() {
    const { googleClientId: id, googleClientSecret: secret, secretKey: key } = this.config;
    if (!id || !secret || !key) {
      throw new AppError(
        400,
        "Google ist nicht eingerichtet: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET und COCKPIT_SECRET_KEY in .env setzen.",
      );
    }
    return { id, secret, key };
  }

  private row() {
    return this.db.select().from(googleAuth).where(eq(googleAuth.id, "main")).get();
  }

  /** Hat die bestehende Verbindung diese Berechtigung? (ältere Verbindungen ohne gmail.modify) */
  hasScope(scope: string): boolean {
    return (this.row()?.scopes ?? "").split(/\s+/).includes(scope);
  }

  status(): GoogleStatus {
    const row = this.row();
    return {
      configured: this.configured,
      connected: Boolean(row),
      email: row?.email ?? null,
      connectedAt: row?.connectedAt ?? null,
      redirectUri: this.config.googleRedirectUri,
    };
  }

  /** Adresse für die Anmeldung bei Google; `state` schützt vor untergeschobenen Rückmeldungen. */
  authUrl(): string {
    const { id } = this.secrets();
    const state = randomBytes(24).toString("hex");
    const now = Date.now();
    for (const [s, exp] of this.states) if (exp < now) this.states.delete(s);
    this.states.set(state, now + 10 * 60_000);
    const params = new URLSearchParams({
      client_id: id,
      redirect_uri: this.config.googleRedirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
      state,
    });
    return `${AUTH_URL}?${params}`;
  }

  /** Tauscht den Code gegen Tokens und speichert sie verschlüsselt. */
  async handleCallback(code: string, state: string): Promise<string | null> {
    const exp = this.states.get(state);
    this.states.delete(state);
    if (!exp || exp < Date.now())
      throw new AppError(400, "Ungültige oder abgelaufene Anmeldung, bitte neu verbinden.");
    const { id, secret, key } = this.secrets();
    const res = await this.postForm(TOKEN_URL, {
      code,
      client_id: id,
      client_secret: secret,
      redirect_uri: this.config.googleRedirectUri,
      grant_type: "authorization_code",
    });
    if (!res.refresh_token)
      throw new AppError(
        400,
        "Google hat keinen dauerhaften Zugang geliefert, bitte erneut verbinden.",
      );
    const access = String(res.access_token);
    const info = (await this.get(USERINFO_URL, access)) as { email?: string };
    const values = {
      id: "main",
      email: info.email ?? null,
      scopes: String(res.scope ?? GOOGLE_SCOPES.join(" ")),
      refreshTokenEnc: encrypt(String(res.refresh_token), key),
      accessTokenEnc: encrypt(access, key),
      accessExpiresAt: new Date(Date.now() + Number(res.expires_in ?? 3600) * 1000).toISOString(),
      connectedAt: nowIso(),
    };
    this.db
      .insert(googleAuth)
      .values(values)
      .onConflictDoUpdate({ target: googleAuth.id, set: values })
      .run();
    return values.email;
  }

  /** Verbindung trennen: Zugang bei Google widerrufen (soweit möglich) und lokal löschen. */
  async disconnect(): Promise<void> {
    const row = this.row();
    if (!row) return;
    try {
      const { key } = this.secrets();
      await this.fetcher(
        `${REVOKE_URL}?token=${encodeURIComponent(decrypt(row.refreshTokenEnc, key))}`,
        { method: "POST" },
      );
    } catch {
      // Widerruf ist nur ein Zusatz; lokal löschen wir in jedem Fall
    }
    this.db.delete(googleAuth).where(eq(googleAuth.id, "main")).run();
  }

  private async postForm(
    url: string,
    body: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    const res = await this.fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok)
      throw new GoogleError(
        res.status,
        String(json.error_description ?? json.error ?? `Google-Fehler ${res.status}`),
      );
    return json;
  }

  private async get(url: string, token: string): Promise<unknown> {
    const res = await this.fetcher(url, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new GoogleError(res.status, `Google-Fehler ${res.status}`);
    return res.json();
  }

  /** Gültiges Zugriffstoken; wird bei Bedarf mit dem Refresh-Token erneuert. */
  private async accessToken(force = false): Promise<string> {
    const row = this.row();
    if (!row) throw new AppError(409, "Google ist nicht verbunden.");
    const { id, secret, key } = this.secrets();
    const valid =
      row.accessTokenEnc &&
      row.accessExpiresAt &&
      Date.parse(row.accessExpiresAt) - Date.now() > 60_000;
    if (valid && !force) return decrypt(row.accessTokenEnc as string, key);
    try {
      const res = await this.postForm(TOKEN_URL, {
        client_id: id,
        client_secret: secret,
        refresh_token: decrypt(row.refreshTokenEnc, key),
        grant_type: "refresh_token",
      });
      const access = String(res.access_token);
      this.db
        .update(googleAuth)
        .set({
          accessTokenEnc: encrypt(access, key),
          accessExpiresAt: new Date(
            Date.now() + Number(res.expires_in ?? 3600) * 1000,
          ).toISOString(),
        })
        .where(eq(googleAuth.id, "main"))
        .run();
      return access;
    } catch (e) {
      if (e instanceof GoogleError && (e.status === 400 || e.status === 401)) {
        this.db.delete(googleAuth).where(eq(googleAuth.id, "main")).run();
        throw new AppError(409, "Die Verbindung zu Google ist abgelaufen. Bitte neu verbinden.");
      }
      throw e;
    }
  }

  /** Aufruf der Google-API (JSON). Bei 401 einmal mit frischem Token wiederholt. */
  async api<T>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const send = async (token: string) =>
      this.fetcher(url, {
        method: init.method ?? "GET",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    let res = await send(await this.accessToken());
    if (res.status === 401) res = await send(await this.accessToken(true));
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok)
      throw new GoogleError(res.status, json.error?.message ?? `Google-Fehler ${res.status}`);
    return json as T;
  }
}
