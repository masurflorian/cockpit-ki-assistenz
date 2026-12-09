import type { OpenRouterAccountInfo } from "@cockpit/shared";

const BASE = "https://openrouter.ai/api/v1";
const CACHE_MS = 60_000;

interface KeyData {
  usage?: number;
  usage_daily?: number;
  usage_weekly?: number;
  usage_monthly?: number;
  limit?: number | null;
  limit_remaining?: number | null;
  limit_reset?: string | null;
}
interface CreditsData {
  total_credits?: number;
  total_usage?: number;
}

/**
 * Liest bei OpenRouter, was wirklich verbraucht wurde (mit demselben Schlüssel wie der Chat, nur lesend):
 * Verbrauch und Limit dieses Schlüssels sowie das Guthaben des Kontos. Kurz zwischengespeichert;
 * der Schlüssel verlässt den Server nie.
 */
export class OpenRouterAccount {
  private cache: { at: number; data: OpenRouterAccountInfo } | null = null;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly warnBelowUsd: number,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  get configured(): boolean {
    return Boolean(this.apiKey);
  }

  private async get<T>(path: string): Promise<T> {
    const res = await this.fetcher(`${BASE}${path}`, {
      headers: { authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`OpenRouter antwortet mit ${res.status}`);
    return ((await res.json()) as { data: T }).data;
  }

  async info(force = false): Promise<OpenRouterAccountInfo> {
    const base = { warn: false, warnBelowUsd: this.warnBelowUsd, account: null };
    if (!this.apiKey)
      return { ...base, available: false, error: "Kein OpenRouter-Schlüssel eingerichtet." };
    if (!force && this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.data;
    try {
      const k = await this.get<KeyData>("/key");
      // Das Guthaben des Kontos kann fehlen (andere Schlüsselart); der Rest ist dann trotzdem nützlich
      const credits = await this.get<CreditsData>("/credits").catch(() => null);
      const account =
        credits &&
        typeof credits.total_credits === "number" &&
        typeof credits.total_usage === "number"
          ? {
              totalCredits: credits.total_credits,
              totalUsage: credits.total_usage,
              remaining: credits.total_credits - credits.total_usage,
            }
          : null;
      const data: OpenRouterAccountInfo = {
        available: true,
        key: {
          usage: k.usage ?? 0,
          usageDaily: k.usage_daily ?? 0,
          usageWeekly: k.usage_weekly ?? 0,
          usageMonthly: k.usage_monthly ?? 0,
          limit: k.limit ?? null,
          limitRemaining: k.limit_remaining ?? null,
          limitReset: k.limit_reset ?? null,
        },
        account,
        warn: account !== null && account.remaining < this.warnBelowUsd,
        warnBelowUsd: this.warnBelowUsd,
      };
      this.cache = { at: Date.now(), data };
      return data;
    } catch (e) {
      // Fehler nicht zwischenspeichern, damit der nächste Aufruf neu versucht
      return {
        ...base,
        available: false,
        error: e instanceof Error ? e.message : "Nicht abrufbar",
      };
    }
  }
}
