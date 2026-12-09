import type { Hono } from "hono";
import { AppError } from "./lib/errors.js";
import type { SharePart } from "./modules/share.js";
import type { Services } from "./services.js";

const asText = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * Teilen vom iPhone (Kurzbefehl „An Frieda“): POST /api/teilen mit eigenem Schlüssel
 * (Kopfzeile `Authorization: Bearer …` oder Feld `schluessel`). Felder `inhalt` (Text oder Datei, auch mehrfach)
 * und `titel`; JSON `{ inhalt, titel }` geht auch. Dazu die Verwaltung des Schlüssels und die offenen Einträge.
 */
export function teilenRoutes(api: Hono, s: Services) {
  api.post("/teilen", async (c) => {
    const type = c.req.header("content-type") ?? "";
    let parts: SharePart[] = [];
    let title: string | undefined;
    let formKey: string | undefined;
    if (type.includes("application/json")) {
      const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!b) throw new AppError(400, "Ungültige Anfrage");
      const inhalt = b.inhalt ?? b.text ?? b.url;
      parts = (Array.isArray(inhalt) ? inhalt : [inhalt]).filter(
        (x): x is string => typeof x === "string",
      );
      title = asText(b.titel);
      formKey = asText(b.schluessel);
    } else {
      let form: Record<string, string | File | (string | File)[]>;
      try {
        form = await c.req.parseBody({ all: true });
      } catch {
        throw new AppError(400, "Ungültige Anfrage");
      }
      const raw = [form.inhalt, form.datei, form.dateien, form.text, form.url]
        .flat()
        .filter(Boolean);
      parts = await Promise.all(
        raw.map(async (v) =>
          v instanceof File
            ? { name: v.name, type: v.type, data: new Uint8Array(await v.arrayBuffer()) }
            : String(v),
        ),
      );
      title = asText(form.titel);
      formKey = asText(form.schluessel);
    }
    const bearer = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!s.share.checkToken(bearer ?? formKey))
      throw new AppError(403, "Schlüssel fehlt oder ist falsch");
    const items = await s.share.add(parts, title);
    return c.json({ ok: true, angekommen: items.map((i) => i.title ?? i.kind) }, 201);
  });

  api.get("/teilen/status", (c) => c.json(s.share.status()));
  api.post("/teilen/schluessel", (c) => c.json({ token: s.share.createToken() }, 201));
  api.delete("/teilen/schluessel", (c) => {
    s.share.revokeToken();
    return c.body(null, 204);
  });
  api.get("/teilen/offen", (c) => c.json(s.share.open()));
  api.post("/teilen/:id/geoeffnet", (c) => c.json(s.share.markOpened(c.req.param("id"))));
}
