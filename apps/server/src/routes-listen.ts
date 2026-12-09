import type { Hono } from "hono";
import { z } from "zod";
import { body } from "./lib/body.js";
import type { Services } from "./services.js";

const Name = z.string().trim().min(1).max(200);
const ItemText = z.string().trim().min(1).max(500);

/** Listen: eigene Listen mit Einträgen und Notizen für die Oberfläche (Todos stehen in `routes.ts`). */
export function listenRoutes(api: Hono, s: Services) {
  // ---------- Eigene Listen ----------
  api.get("/listen", (c) => c.json(s.lists.all()));
  api.post("/listen", async (c) => {
    const b = await body(c, z.object({ name: Name }));
    return c.json(s.lists.create(b.name).list, 201);
  });
  api.get("/listen/:id", (c) => {
    const id = c.req.param("id");
    return c.json({ list: s.lists.get(id), items: s.lists.items(id) });
  });
  api.patch("/listen/:id", async (c) => {
    const b = await body(c, z.object({ name: Name }));
    return c.json(s.lists.rename(c.req.param("id"), b.name).list);
  });
  api.delete("/listen/:id", (c) => {
    s.lists.remove(c.req.param("id"));
    return c.body(null, 204);
  });
  api.post("/listen/:id/eintraege", async (c) => {
    const b = await body(c, z.object({ text: ItemText }));
    return c.json(s.lists.addItems(c.req.param("id"), [b.text]).items[0], 201);
  });
  api.post("/listen/:id/erledigte-entfernen", (c) => {
    const { changes } = s.lists.clearDone(c.req.param("id"));
    return c.json({ removed: changes.length });
  });
  api.patch("/listeneintraege/:id", async (c) => {
    const b = await body(
      c,
      z.object({ text: ItemText.optional(), erledigt: z.boolean().optional() }),
    );
    const id = c.req.param("id");
    if (b.text !== undefined) s.lists.updateItem(id, b.text);
    if (b.erledigt !== undefined) s.lists.setDone(id, b.erledigt);
    return c.json(s.lists.getItem(id));
  });
  api.delete("/listeneintraege/:id", (c) => {
    s.lists.removeItem(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Notizen ----------
  api.get("/notizen", (c) => c.json(s.notes.all()));
  api.post("/notizen", async (c) => {
    const b = await body(c, z.object({ title: Name, body: z.string().max(20_000).optional() }));
    return c.json(s.notes.create(b.title, b.body).note, 201);
  });
  api.get("/notizen/:id", (c) => c.json(s.notes.get(c.req.param("id"))));
  api.patch("/notizen/:id", async (c) => {
    const b = await body(
      c,
      z.object({ title: Name.optional(), body: z.string().max(20_000).optional() }),
    );
    return c.json(s.notes.update(c.req.param("id"), b).note);
  });
  api.delete("/notizen/:id", (c) => {
    s.notes.remove(c.req.param("id"));
    return c.body(null, 204);
  });
}
