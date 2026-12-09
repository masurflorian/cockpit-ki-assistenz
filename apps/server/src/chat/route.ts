import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  type LanguageModel,
  streamText,
  toUIMessageStream,
  type UIMessage,
  validateUIMessages,
} from "ai";
import { Hono } from "hono";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import type { Services } from "../services.js";
import { getSetting, setSetting } from "../settings.js";
import { decideApproval, MAIL_TOOLS, withMailTaint } from "./approval.js";
import {
  applyApprovalResponses,
  ChatStore,
  contextWindow,
  denyPendingApprovals,
} from "./history.js";
import { buildInstructions } from "./instructions.js";
import { buildTools, TOOL_CATEGORIES } from "./tools.js";
import { recordUsage } from "./usage.js";

const RequestSchema = z.object({
  /** Nur die neueste Nachricht: neue Nutzernachricht oder Assistenten-Nachricht mit Freigabe-Antworten. */
  message: z.object({
    id: z.string().min(1),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.record(z.string(), z.unknown())),
  }),
  area: z.string().max(200).optional(),
});

const generateId = createIdGenerator({ prefix: "msg", size: 16 });

export interface ChatDeps {
  config: Pick<Config, "timeZone" | "approvalSecret" | "openrouterModel">;
  db: Db;
  services: Services;
  /** null = kein Modell konfiguriert (OPENROUTER_API_KEY/OPENROUTER_MODEL fehlen). */
  model: LanguageModel | null;
}

export function chatRoutes(deps: ChatDeps): Hono {
  const { db, services, config } = deps;
  const store = new ChatStore(db);
  const app = new Hono();

  app.get("/chat/session", (c) => {
    const session = store.activeSession();
    return c.json({ id: session.id, messages: store.load(session.id) });
  });

  // Frühere Gespräche: nur lesen (der aktive Verlauf bleibt der einzige schreibbare)
  app.get("/chat/sessions", (c) => c.json(store.listArchived()));
  app.get("/chat/sessions/:id", (c) => {
    const found = store.listArchived().find((s) => s.id === c.req.param("id"));
    if (!found) throw new AppError(404, "Gespräch nicht gefunden");
    return c.json({ ...found, messages: store.load(found.id) });
  });

  app.post("/chat/session", (c) => {
    const session = store.newSession();
    return c.json({ id: session.id, messages: [] }, 201);
  });

  app.post("/chat", async (c) => {
    if (!deps.model) {
      throw new AppError(
        400,
        "Kein KI-Modell eingerichtet: OPENROUTER_API_KEY und OPENROUTER_MODEL in .env setzen.",
      );
    }
    const parsed = RequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, "Ungültige Chat-Anfrage");
    const incoming = parsed.data.message as unknown as UIMessage;

    const session = store.activeSession();
    let history = store.load(session.id);
    if (incoming.role === "user") {
      history = denyPendingApprovals(history, "Automatisch abgelehnt: neue Nachricht");
      history.push(incoming);
    } else {
      // Freigabe-Antwort: nur die bekannte letzte Assistenten-Nachricht darf ersetzt werden.
      const last = history.at(-1);
      if (!last || last.id !== incoming.id || last.role !== "assistant") {
        throw new AppError(409, "Diese Freigabe gehört nicht zum aktuellen Gespräch.");
      }
      history[history.length - 1] = applyApprovalResponses(last, incoming);
      history = denyPendingApprovals(
        history,
        "Automatisch abgelehnt: nicht beantwortet",
        history.length - 1,
      );
    }
    // Sofort speichern, damit nichts verloren geht, falls die Verbindung abbricht.
    store.save(session.id, history);

    const lastUserText = [...history]
      .reverse()
      .find((m) => m.role === "user")
      ?.parts.flatMap((p) => (p.type === "text" ? [p.text] : []))
      .join(" ")
      // Markierungen („[Bezug: …]“, „[Sprachnachricht]“, „[Unsicher erkannt: …]“) gehören nicht in die Wissenssuche
      ?.replace(/^\[(?:Sprachnachricht|Bezug:[^\]]*|Unsicher erkannt:[^\]]*)\]\n?/gm, "");
    const knowledge = lastUserText ? await services.knowledge.search(lastUserText, 3) : [];
    const instructions = buildInstructions({
      assistant: getSetting(db, "assistant"),
      now: new Date(),
      timeZone: config.timeZone,
      area: parsed.data.area,
      knowledge,
      rules: services.rules.list().map((r) => r.text),
    });
    const approvals = getSetting(db, "approvals");
    // Mailtext im bisherigen Gespräch gesehen? Dann braucht jede Änderung eine Freigabe.
    const taint = {
      mail: history.some((m) =>
        m.parts.some((p) => MAIL_TOOLS.has(String(p.type).replace(/^tool-/, ""))),
      ),
    };

    const stream = createUIMessageStream({
      originalMessages: history,
      generateId,
      execute: async ({ writer }) => {
        // Hat die Assistentin das Home automatisch geordnet, meldet sie es einmal beim nächsten Gespräch
        const home = getSetting(db, "home");
        if (home.pendingAutoNote) {
          writer.write({
            type: "data-remembered",
            id: home.pendingAutoNote.logId,
            data: {
              logId: home.pendingAutoNote.logId,
              title: home.pendingAutoNote.text,
              slug: "",
              created: true,
            },
          });
          setSetting(db, "home", { ...home, pendingAutoNote: null });
        }
        const tools = buildTools({ services, db, sessionId: session.id, writer, taint });
        let modelMessages: Awaited<ReturnType<typeof convertToModelMessages>>;
        try {
          const valid = await validateUIMessages({ messages: contextWindow(history), tools });
          modelMessages = await convertToModelMessages(valid, {
            tools,
            ignoreIncompleteToolCalls: true,
          });
        } catch {
          // Alter/kaputter Verlauf: nur mit der aktuellen Nachricht weitermachen.
          modelMessages = await convertToModelMessages([incoming], {
            tools,
            ignoreIncompleteToolCalls: true,
          });
        }
        const result = streamText({
          model: deps.model as LanguageModel,
          instructions,
          messages: modelMessages,
          tools,
          stopWhen: isStepCount(8),
          toolApproval: ({ toolCall }) => {
            const name = toolCall.toolName;
            if (MAIL_TOOLS.has(name)) taint.mail = true;
            return withMailTaint(
              decideApproval(name, TOOL_CATEGORIES, approvals),
              TOOL_CATEGORIES[name as keyof typeof TOOL_CATEGORIES],
              taint.mail,
              name,
            );
          },
          onEnd: (event) =>
            recordUsage(db, {
              sessionId: session.id,
              model: config.openrouterModel ?? "unbekannt",
              steps: event.steps as never,
            }),
          ...(config.approvalSecret
            ? { experimental_toolApprovalSecret: config.approvalSecret }
            : {}),
        });
        void result.consumeStream();
        writer.merge(toUIMessageStream({ stream: result.stream, tools }));
      },
      onError: (error) => {
        console.error("Chat-Fehler:", error);
        return "Da ist etwas schiefgegangen. Versuch es nochmal.";
      },
      onEnd: ({ messages }) => {
        store.save(session.id, messages);
      },
    });

    // Zwei Zweige: einer geht ans Handy, einer wird immer serverseitig zu Ende gelesen.
    // So läuft die Antwort samt Speichern (onEnd) auch dann fertig, wenn die App im
    // Hintergrund ist und die Verbindung abbricht.
    const [toClient, toServer] = stream.tee();
    void toServer.pipeTo(new WritableStream()).catch(() => {});
    return createUIMessageStreamResponse({ stream: toClient });
  });

  return app;
}
