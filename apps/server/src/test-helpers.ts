import type { LanguageModel } from "ai";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db/index.js";
import type { FakeGoogle } from "./google/fake.js";
import type { Suggester } from "./lib/doc-suggest.js";
import { type Embedder, noEmbedder } from "./lib/embeddings.js";
import type { MailClassifier } from "./lib/mail-ai.js";
import type { TextReader } from "./lib/pdf-text.js";
import type { Transcriber } from "./lib/stt.js";
import type { PushSender } from "./modules/push.js";
import { createServices } from "./services.js";

/** Frische In-Memory-Instanz für Tests (ohne Tailscale-Prüfung, ohne Ollama, ohne echtes Modell). */
export async function testApp(
  opts: {
    embedder?: Embedder;
    model?: LanguageModel | null;
    google?: FakeGoogle;
    googleConfigured?: boolean;
    /** Nachbau von OpenRouter (sonst keine Abfrage) und Schlüssel dafür */
    openrouter?: typeof fetch;
    openrouterKey?: string;
    /** Nachbau von Texterkennung und lokalem Modell für Dokumente */
    reading?: { reader: TextReader; suggester: Suggester };
    /** Nachbau der Spracherkennung */
    transcriber?: Transcriber;
    /** Nachbau des Push-Versands */
    pushSender?: PushSender;
    /** Nachbau von Kurzfassung und Einstufung der Mails */
    mailClassifier?: MailClassifier;
    /** Nachbau der tagesschau-Schnittstelle */
    newsFetch?: typeof fetch;
    /** Nachbau des Modells für „Heute im Postfach“ */
    digestWriter?: Parameters<typeof createServices>[0]["digestWriter"];
    /** Ordner mit gebauter Oberfläche (sonst nur API) */
    webDir?: string;
    /** Recherche: Schlüssel für die Websuche und Nachbau von Brave/Seitenabruf */
    braveKey?: string;
    research?: Parameters<typeof createServices>[0]["research"];
  } = {},
) {
  const embedder = opts.embedder ?? noEmbedder;
  const config = {
    ...loadConfig({ NODE_ENV: "test" }),
    dataDir: ":memory:",
    approvalSecret: "test-secret",
    openrouterApiKey: opts.openrouterKey,
    creditWarnUsd: 2,
    braveApiKey: opts.braveKey,
    webDir: opts.webDir,
    ...(opts.googleConfigured === false
      ? {}
      : {
          googleClientId: "test-client",
          googleClientSecret: "test-client-secret",
          secretKey: "test-secret-key-test-secret-key",
        }),
  };
  const db = await openDb(":memory:");
  const services = createServices({
    config,
    db,
    embedder,
    googleFetch: opts.google?.fetch,
    openrouterFetch: opts.openrouter,
    reading: opts.reading,
    transcriber: opts.transcriber,
    pushSender: opts.pushSender,
    mailClassifier: opts.mailClassifier,
    digestWriter: opts.digestWriter,
    newsFetch: opts.newsFetch,
    research: opts.research,
  });
  const app = createApp({ config, db, embedder, services, model: opts.model ?? null });
  return { config, db, embedder, services, app };
}
