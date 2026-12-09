import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Config {
  env: "development" | "production" | "test";
  port: number;
  /** Adresse, auf der der Server lauscht. Standard nur localhost; im Container 0.0.0.0 (Veröffentlichung nur auf 127.0.0.1 des Hosts). */
  host: string;
  /** Ordner mit der gebauten Oberfläche; ohne Angabe liefert der Server nur die API (Entwicklung) */
  webDir: string | undefined;
  dataDir: string;
  timeZone: string;
  /** Tailscale-Prüfung: Pflicht außer in development/test (fail-closed). */
  requireTailscale: boolean;
  allowedLogins: string[];
  openrouterApiKey: string | undefined;
  openrouterModel: string | undefined;
  /** Erlaubte OpenRouter-Anbieter (Slugs). Anfragen gehen nur an diese, nie an andere. */
  openrouterProviders: string[];
  /** Warnung, wenn das OpenRouter-Guthaben unter diesen Betrag (Dollar) fällt */
  creditWarnUsd: number;
  approvalSecret: string | undefined;
  ollamaUrl: string;
  /** Lokales Modell zum Benennen und Auslesen von Dokumenten */
  docModel: string;
  /** Adresse der lokalen Spracherkennung (leer = Sprachnachrichten aus) */
  sttUrl: string | undefined;
  /** Cloud-Modell zum Benennen von Dokumenten (OpenRouter); leer = nur lokales Modell */
  namingModel: string | undefined;
  namingProviders: string[];
  embeddingModel: string;
  /** Google (Phase 2): leer = Google nicht eingerichtet */
  googleClientId: string | undefined;
  googleClientSecret: string | undefined;
  googleRedirectUri: string;
  /** Schlüssel für verschlüsselte Zugangsdaten in der Datenbank (langer Zufallswert) */
  secretKey: string | undefined;
  /** Brave Search API (Websuche für den Recherche-Agenten); leer = Websuche aus */
  braveApiKey: string | undefined;
  /** Modell des Recherche-Agenten (OpenRouter); leer = das Chat-Modell */
  researchModel: string | undefined;
  /** Vorschau auf einer Datenkopie: keine Pushes, kein Google, keine Hintergrundabrufe, kein Mistral */
  preview: boolean;
}

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/** Lädt `.env` aus dem Repo-Wurzelordner, falls vorhanden (Node-eigene Funktion, kein Paket). */
export function loadDotEnv(): void {
  const file = resolve(repoRoot, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}

/** Große, bekannte Anbieter mit ZDR; bewusst ohne chinesische (z-ai, siliconflow) und kleine. */
const DEFAULT_PROVIDERS = "deepinfra,together,fireworks,nebius,mistral";

const list = (value: string) =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode =
    env.NODE_ENV === "development" || env.NODE_ENV === "test" ? env.NODE_ENV : "production";
  return {
    env: mode,
    preview: env.COCKPIT_PREVIEW === "1",
    port: Number(env.PORT ?? 3000),
    host: env.COCKPIT_HOST ?? "127.0.0.1",
    webDir: env.COCKPIT_WEB_DIR
      ? resolve(env.COCKPIT_WEB_DIR)
      : mode === "production" && existsSync(resolve(repoRoot, "apps/web/dist"))
        ? resolve(repoRoot, "apps/web/dist")
        : undefined,
    dataDir: resolve(env.COCKPIT_DATA_DIR ?? resolve(repoRoot, "data")),
    timeZone: env.COCKPIT_TIMEZONE ?? "Europe/Berlin",
    requireTailscale: mode === "production" ? true : env.COCKPIT_REQUIRE_TAILSCALE === "true",
    allowedLogins: list(env.COCKPIT_ALLOWED_LOGINS ?? ""),
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    openrouterModel: env.OPENROUTER_MODEL || undefined,
    openrouterProviders: list(env.OPENROUTER_PROVIDERS ?? DEFAULT_PROVIDERS),
    creditWarnUsd: Number(env.COCKPIT_CREDIT_WARN_USD ?? 1),
    approvalSecret: env.COCKPIT_APPROVAL_SECRET || undefined,
    ollamaUrl: env.OLLAMA_URL ?? "http://127.0.0.1:11434",
    docModel: env.OLLAMA_DOC_MODEL ?? "qwen3:4b",
    sttUrl: env.STT_URL || undefined,
    namingModel: env.DOC_NAMING_MODEL ?? "mistralai/mistral-small-2603",
    namingProviders: list(env.DOC_NAMING_PROVIDERS ?? "mistral"),
    embeddingModel: env.COCKPIT_EMBEDDING_MODEL ?? "bge-m3",
    googleClientId: env.GOOGLE_CLIENT_ID || undefined,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || undefined,
    googleRedirectUri: env.GOOGLE_REDIRECT_URI ?? "http://localhost:5173/api/google/callback",
    secretKey: env.COCKPIT_SECRET_KEY || undefined,
    braveApiKey: env.BRAVE_API_KEY || undefined,
    researchModel: env.COCKPIT_RESEARCH_MODEL || undefined,
  };
}
