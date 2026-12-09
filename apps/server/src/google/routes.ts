import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { getSetting } from "../settings.js";
import type { CalendarSync } from "./calendar-sync.js";
import type { GoogleClient } from "./client.js";
import type { GmailService } from "./gmail.js";

/** Anmeldung bei Google und Verbindungsstatus. */
export function googleRoutes(
  google: GoogleClient,
  sync: CalendarSync,
  gmail: GmailService,
  db: Db,
): Hono {
  const app = new Hono();
  let mailCache: { at: number; data: unknown } | null = null;
  app.get("/google/status", (c) =>
    c.json({ ...google.status(), calendar: getSetting(db, "google") }),
  );
  // Neue Mails für die Anzeige im Briefing (Absender, Betreff, Vorschau; kurz zwischengespeichert)
  app.get("/google/mails/neu", async (c) => {
    if (!google.status().connected) return c.json({ connected: false, mails: [] });
    if (mailCache && Date.now() - mailCache.at < 5 * 60_000) return c.json(mailCache.data);
    const mails = (await gmail.digest(15, 400)).map((m) => ({
      id: m.id,
      von: m.from,
      betreff: m.subject,
      datum: m.date,
      vorschau: m.text.slice(0, 160),
    }));
    const data = { connected: true, mails };
    mailCache = { at: Date.now(), data };
    return c.json(data);
  });
  app.post("/google/sync", async (c) => c.json(await sync.run()));
  // Welche anderen Google-Kalender werden übernommen (nur lesen)?
  app.get("/google/kalender", async (c) => {
    if (!google.status().connected) return c.json([]);
    return c.json(await sync.calendars());
  });
  app.patch("/google/kalender/:id", async (c) => {
    const parsed = z
      .object({ enabled: z.boolean() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "enabled (true/false) fehlt");
    const id = decodeURIComponent(c.req.param("id"));
    if (!(await sync.calendars()).some((k) => k.id === id))
      throw new AppError(404, "Kalender nicht gefunden");
    sync.setCalendarEnabled(id, parsed.data.enabled);
    await sync.run(); // Termine sofort holen bzw. entfernen
    return c.json(await sync.calendars());
  });
  app.post("/google/connect", (c) => c.json({ url: google.authUrl() }));
  app.get("/google/callback", async (c) => {
    if (c.req.query("error")) return c.redirect("/ich/google?google=abgebrochen");
    try {
      await google.handleCallback(c.req.query("code") ?? "", c.req.query("state") ?? "");
      return c.redirect("/ich/google?google=verbunden");
    } catch {
      return c.redirect("/ich/google?google=fehler");
    }
  });
  app.post("/google/disconnect", async (c) => {
    await google.disconnect();
    return c.body(null, 204);
  });
  return app;
}
