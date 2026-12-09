import type { MiddlewareHandler } from "hono";
import type { Config } from "./config.js";

/**
 * Zugriffsschutz über Tailscale: `tailscale serve` setzt den Header `Tailscale-User-Login`.
 * Der Server lauscht nur auf 127.0.0.1, damit niemand im Heimnetz den Header selbst setzen kann.
 * Fail-closed: Ist die Prüfung aktiv und keine Login-Liste konfiguriert, wird alles abgelehnt.
 */
export function tailscaleAuth(config: Pick<Config, "requireTailscale" | "allowedLogins">) {
  const allowed = new Set(config.allowedLogins.map((l) => l.toLowerCase()));
  const handler: MiddlewareHandler = async (c, next) => {
    if (!config.requireTailscale) return next();
    const login = c.req.header("Tailscale-User-Login")?.toLowerCase();
    if (!login || !allowed.has(login)) {
      return c.json({ error: "Kein Zugriff" }, 403);
    }
    return next();
  };
  return handler;
}
