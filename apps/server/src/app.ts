import { relative } from "node:path";
import type { Health } from "@cockpit/shared";
import { serveStatic } from "@hono/node-server/serve-static";
import type { LanguageModel } from "ai";
import { Hono } from "hono";
import { tailscaleAuth } from "./auth.js";
import { createChatModel } from "./chat/model.js";
import { chatRoutes } from "./chat/route.js";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { googleRoutes } from "./google/routes.js";
import type { Embedder } from "./lib/embeddings.js";
import { AppError } from "./lib/errors.js";
import { apiRoutes } from "./routes.js";
import { createServices, type Services } from "./services.js";
import { getSetting } from "./settings.js";
import { textRoutes } from "./text-routes.js";

export interface AppDeps {
  config: Config;
  db: Db;
  embedder: Embedder;
  services?: Services;
  /** Für Tests ersetzbar; Standard: OpenRouter laut Konfiguration (oder null). */
  model?: LanguageModel | null;
}

export function createApp(deps: AppDeps): Hono {
  const { config, db } = deps;
  const services = deps.services ?? createServices(deps);
  const model = deps.model === undefined ? createChatModel(config) : deps.model;
  // Recherche-Agent: eigenes Modell, wenn eingestellt, sonst das Chat-Modell
  const researchModel =
    config.researchModel && deps.model === undefined
      ? createChatModel(config, config.researchModel)
      : model;
  services.research.setModel(
    researchModel,
    config.researchModel ?? config.openrouterModel ?? "unbekannt",
  );
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof AppError) return c.json({ ...err.details, error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "Interner Fehler" }, 500);
  });

  app.use("/api/*", tailscaleAuth(config));

  app.get("/api/health", (c) => {
    const body: Health = {
      status: "ok",
      name: getSetting(db, "assistant").name,
      time: new Date().toISOString(),
    };
    return c.json(body);
  });

  app.route("/api", apiRoutes(services, db));
  app.route("/api", chatRoutes({ config, db, services, model }));
  app.route("/api", textRoutes({ config, db, services, model }));
  app.route("/api", googleRoutes(services.google, services.calendarSync, services.gmail, db));

  // Gebaute Oberfläche ausliefern (Produktion). API-Adressen nie durch die Startseite ersetzen.
  if (config.webDir) {
    const root = relative(process.cwd(), config.webDir) || ".";
    const files = serveStatic({ root });
    const index = serveStatic({ root, path: "index.html" });
    app.get("*", (c, next) => (c.req.path.startsWith("/api/") ? next() : files(c, next)));
    app.get("*", (c, next) => (c.req.path.startsWith("/api/") ? next() : index(c, next)));
  }

  return app;
}
