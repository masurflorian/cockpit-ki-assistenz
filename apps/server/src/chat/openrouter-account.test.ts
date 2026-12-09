import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { OpenRouterAccount } from "./openrouter-account.js";

/** Nachbau von OpenRouter: zählt Aufrufe, kann Fehler liefern. */
function fakeOpenRouter(
  opts: { credits?: unknown; key?: unknown; creditsStatus?: number; keyStatus?: number } = {},
) {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push(`${path} ${new Headers(init?.headers).get("authorization")}`);
    if (path === "/api/v1/key") {
      if (opts.keyStatus) return new Response("{}", { status: opts.keyStatus });
      return Response.json({
        data: opts.key ?? {
          usage: 0.054,
          usage_daily: 0.05,
          usage_weekly: 0.054,
          usage_monthly: 0.054,
          limit: 5,
          limit_remaining: 4.946,
          limit_reset: "weekly",
        },
      });
    }
    if (path === "/api/v1/credits") {
      if (opts.creditsStatus) return new Response("{}", { status: opts.creditsStatus });
      return Response.json({ data: opts.credits ?? { total_credits: 30, total_usage: 29.5 } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { calls, fetcher };
}

describe("OpenRouter-Konto", () => {
  it("liest Verbrauch und Limit des Schlüssels sowie das Guthaben des Kontos und warnt bei wenig Guthaben", async () => {
    const f = fakeOpenRouter();
    const info = await new OpenRouterAccount("sk-test", 2, f.fetcher).info();
    expect(info).toMatchObject({
      available: true,
      key: {
        usage: 0.054,
        usageDaily: 0.05,
        limit: 5,
        limitRemaining: 4.946,
        limitReset: "weekly",
      },
      warn: true, // 0,50 $ Rest liegen unter 2 $
      warnBelowUsd: 2,
    });
    expect(info.account?.remaining).toBeCloseTo(0.5);
    expect(f.calls.every((c) => c.endsWith("Bearer sk-test"))).toBe(true);
  });

  it("warnt nicht, wenn genug Guthaben da ist", async () => {
    const f = fakeOpenRouter({ credits: { total_credits: 30, total_usage: 10 } });
    expect((await new OpenRouterAccount("k", 2, f.fetcher).info()).warn).toBe(false);
  });

  it("speichert kurz zwischen; „neu“ erzwingt eine frische Abfrage", async () => {
    const f = fakeOpenRouter();
    const acc = new OpenRouterAccount("k", 2, f.fetcher);
    await acc.info();
    await acc.info();
    expect(f.calls).toHaveLength(2); // einmal /key, einmal /credits
    await acc.info(true);
    expect(f.calls).toHaveLength(4);
  });

  it("ohne Guthaben-Abfrage (anderer Schlüsseltyp) bleibt der Rest nutzbar", async () => {
    const f = fakeOpenRouter({ creditsStatus: 403 });
    const info = await new OpenRouterAccount("k", 2, f.fetcher).info();
    expect(info).toMatchObject({ available: true, account: null, warn: false });
    expect(info.key?.usage).toBe(0.054);
  });

  it("Fehler und fehlender Schlüssel werden verständlich gemeldet; Fehler werden nicht zwischengespeichert", async () => {
    expect(await new OpenRouterAccount(undefined, 2).info()).toMatchObject({
      available: false,
      error: expect.stringContaining("Schlüssel"),
    });

    let fail = true;
    const f = fakeOpenRouter();
    const flaky = ((i: RequestInfo | URL, init?: RequestInit) =>
      fail
        ? Promise.resolve(new Response("{}", { status: 500 }))
        : f.fetcher(i, init)) as typeof fetch;
    const acc = new OpenRouterAccount("k", 2, flaky);
    expect(await acc.info()).toMatchObject({
      available: false,
      error: "OpenRouter antwortet mit 500",
    });
    fail = false;
    expect((await acc.info()).available).toBe(true); // nächster Aufruf versucht es neu
  });
});

describe("OpenRouter: Route und Werkzeug", () => {
  it("GET /api/verbrauch/openrouter liefert die Zahlen, der Schlüssel taucht nie in der Antwort auf", async () => {
    const f = fakeOpenRouter();
    const { app } = await testApp({ openrouter: f.fetcher, openrouterKey: "sk-or-geheim" });
    const res = await app.request("/api/verbrauch/openrouter");
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text).account.remaining).toBeCloseTo(0.5);
    expect(text).not.toContain("sk-or-geheim");
  });

  it("ohne Schlüssel: verständliche Meldung statt Fehler", async () => {
    const { app } = await testApp();
    const body = await (await app.request("/api/verbrauch/openrouter")).json();
    expect(body).toMatchObject({ available: false });
  });
});
