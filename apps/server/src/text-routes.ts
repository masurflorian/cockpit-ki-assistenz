import type { BriefingData } from "@cockpit/shared";
import type { LanguageModel } from "ai";
import { Hono } from "hono";
import { z } from "zod";
import { asData, briefingInstructions, writeText } from "./chat/writer.js";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { AppError } from "./lib/errors.js";
import { briefingFacts, buildBriefing } from "./modules/briefing.js";
import {
  acceptItems,
  discardItems,
  IMPORT_MAX_CHARS,
  importInstructions,
  openItems,
  parseItems,
  storeItems,
} from "./modules/knowledge-import.js";
import { getStoredText, storeText } from "./modules/texts.js";
import type { Services } from "./services.js";
import { getSetting } from "./settings.js";

export interface TextRouteDeps {
  config: Pick<Config, "timeZone" | "openrouterModel">;
  db: Db;
  services: Services;
  model: LanguageModel | null;
}

/** Tagesbriefing: Fakten regelbasiert, Absatz von der Assistentin (gespeichert). Wird in Etappe 8d zur Mail-Tageszusammenfassung; bis dahin ruft die Oberfläche es nicht mehr auf. */
export function textRoutes(deps: TextRouteDeps): Hono {
  const { config, db, services } = deps;
  const app = new Hono();
  // Gleichzeitige Anfragen für denselben Zeitraum teilen sich eine Modellanfrage
  const running = new Map<string, Promise<string>>();

  async function generate(
    kind: "briefing" | "review",
    period: string,
    force: boolean,
    make: () =>
      | { instructions: string; prompt: string }
      | Promise<{ instructions: string; prompt: string }>,
  ): Promise<string> {
    if (!deps.model) {
      throw new AppError(
        400,
        "Kein KI-Modell eingerichtet: OPENROUTER_API_KEY und OPENROUTER_MODEL in .env setzen.",
      );
    }
    const cached = force ? null : getStoredText(db, kind, period);
    if (cached) return cached;
    const key = `${kind}:${period}`;
    const pending = running.get(key);
    if (pending) return pending;
    const model = deps.model;
    const job = (async () => {
      const modelName = config.openrouterModel ?? "unbekannt";
      const text = await writeText({ db, model, modelName }, await make());
      storeText(db, { kind, period, text, model: modelName });
      return text;
    })().finally(() => running.delete(key));
    running.set(key, job);
    return job;
  }

  const briefing = () => buildBriefing(services, config.timeZone);

  app.get("/briefing", (c) => {
    const b = briefing();
    const data: BriefingData = { ...b, paragraph: getStoredText(db, "briefing", b.date) };
    return c.json(data);
  });
  app.post("/briefing/text", async (c) => {
    const force = (await c.req.json().catch(() => ({})))?.neu === true;
    const b = briefing();
    const assistant = getSetting(db, "assistant");
    const paragraph = await generate("briefing", b.date, force, async () => {
      // Neue Mails mit Text (Hauptposteingang, ohne als privat markierte). Die Anfrage hat keine
      // Werkzeuge: ein eingeschleuster Satz in einer Mail kann hier nichts auslösen.
      let mails: { von: string; betreff: string; text: string }[] = [];
      if (services.google.status().connected) {
        try {
          mails = (await services.gmail.digest()).map((m) => ({
            von: m.from,
            betreff: m.subject,
            text: m.text,
          }));
        } catch {
          // Google nicht erreichbar: Briefing ohne Mails
        }
      }
      return {
        instructions: briefingInstructions(assistant),
        prompt: `Schreibe den Absatz für das Briefing von heute.\n${asData({ ...briefingFacts(b), neueMails: mails })}`,
      };
    });
    return c.json({ paragraph });
  });

  // ---------- Wissen importieren (Text aus anderen Chats oder Notizen → Notizvorschläge) ----------
  const importDeps = {
    db,
    proposals: services.proposals,
    knowledge: services.knowledge,
    activity: services.activity,
  };
  app.post("/wissen/import", async (c) => {
    const body = z.object({ text: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw new AppError(400, "Es fehlt der Text.");
    const text = body.data.text.trim();
    if (text.length > IMPORT_MAX_CHARS) {
      throw new AppError(
        413,
        `Der Text ist zu lang (höchstens ${IMPORT_MAX_CHARS.toLocaleString("de-DE")} Zeichen).`,
      );
    }
    if (!text) throw new AppError(400, "Es fehlt der Text.");
    if (!deps.model) {
      throw new AppError(
        400,
        "Kein KI-Modell eingerichtet: OPENROUTER_API_KEY und OPENROUTER_MODEL in .env setzen.",
      );
    }
    // Ein Aufruf ohne Werkzeuge: Der Text ist Fremdtext in <daten>, er kann nichts auslösen.
    const answer = await writeText(
      { db, model: deps.model, modelName: config.openrouterModel ?? "unbekannt" },
      {
        instructions: importInstructions(getSetting(db, "assistant")),
        prompt: `Schlage Notizen aus diesem Text vor.\n${asData({ text })}`,
      },
    );
    return c.json(storeItems(importDeps, parseItems(answer), text.length));
  });
  // Noch offene Vorschläge (24 Stunden lang)
  app.get("/wissen/import/offen", (c) => {
    const open = services.proposals
      .list({ kind: "knowledge", status: "open" })
      .map((p) => ({ importId: p.id, proposals: openItems(p) }))
      .filter((x) => x.proposals.length > 0);
    return c.json({ imports: open });
  });
  const EditSchema = z.object({
    title: z.string().max(80).optional(),
    body: z.string().max(4000).optional(),
    topic: z.string().max(40).optional(),
  });
  app.post("/wissen/import/:id/accept", async (c) => {
    const b = z
      .object({
        ids: z.union([z.literal("all"), z.array(z.string()).max(60)]),
        edits: z.record(z.string(), EditSchema).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!b.success) throw new AppError(400, "Ungültige Auswahl.");
    return c.json(acceptItems(importDeps, c.req.param("id"), b.data.ids, b.data.edits));
  });
  app.post("/wissen/import/:id/discard", async (c) => {
    const b = z
      .object({ ids: z.union([z.literal("all"), z.array(z.string()).max(60)]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!b.success) throw new AppError(400, "Ungültige Auswahl.");
    return c.json(discardItems(importDeps, c.req.param("id"), b.data.ids));
  });

  return app;
}
