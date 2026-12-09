import { serve } from "@hono/node-server";
import { generateText, Output } from "ai";
import { createApp } from "./app.js";
import { createNamingModel } from "./chat/model.js";
import { loadConfig, loadDotEnv } from "./config.js";
import { openDb } from "./db/index.js";
import { cloudSuggester, NamingOutputSchema, ollamaSuggester } from "./lib/doc-suggest.js";
import { ollamaEmbedder } from "./lib/embeddings.js";
import { cloudClassifier, MailOutputSchema } from "./lib/mail-ai.js";
import { CliTextReader } from "./lib/pdf-text.js";
import { httpTranscriber } from "./lib/stt.js";
import { cloudDigestWriter } from "./modules/mail-digest.js";
import { migrateUmbau } from "./modules/umbau-migration.js";
import { createServices } from "./services.js";

loadDotEnv();
const config = loadConfig();
const db = await openDb(config.dataDir);
const embedder = ollamaEmbedder(config.ollamaUrl, config.embeddingModel);
// Benennung: Mistral über OpenRouter (ZDR), wenn ein Schlüssel da ist; sonst das kleine lokale Modell
// Vorschau (Kopie der echten Daten): nichts, was nach außen geht
const namingModel = config.preview ? null : createNamingModel(config);
const namingSuggester = namingModel
  ? cloudSuggester(async (system, user) => {
      const result = await generateText({
        model: namingModel,
        system,
        prompt: user,
        temperature: 0,
        output: Output.object({ schema: NamingOutputSchema }),
      });
      return result.output;
    })
  : ollamaSuggester(config.ollamaUrl, config.docModel);
// Mails: Kurzfassung und Einstufung mit demselben Modell (Mistral, ZDR); ohne Schlüssel keine Kurzfassungen
const mailClassifier = namingModel
  ? cloudClassifier(async (system, user) => {
      const result = await generateText({
        model: namingModel,
        system,
        prompt: user,
        temperature: 0,
        output: Output.object({ schema: MailOutputSchema }),
      });
      return result.output;
    })
  : undefined;
// „Heute im Postfach“: derselbe Weg, Text statt Struktur
const digestWriter = namingModel
  ? cloudDigestWriter(config.namingModel ?? "", async (system, user) => {
      const result = await generateText({
        model: namingModel,
        system,
        prompt: user,
        temperature: 0,
      });
      return result.text;
    })
  : undefined;
console.log(
  namingModel
    ? `Dokumente benennen: ${config.namingModel} über OpenRouter (nur Anbieter: ${config.namingProviders.join(", ")})`
    : `Dokumente benennen: lokales Modell ${config.docModel}`,
);

const services = createServices({
  config,
  db,
  embedder,
  transcriber: config.sttUrl ? httpTranscriber(config.sttUrl) : undefined,
  reading: {
    reader: new CliTextReader(),
    suggester: namingSuggester,
  },
  mailClassifier,
  digestWriter,
  ...(config.preview
    ? {
        pushSender: { send: async () => ({ status: 201 }) },
        googleFetch: (async () => {
          throw new Error("Vorschau: Google ist ausgeschaltet.");
        }) as typeof fetch,
        newsFetch: (async () => {
          throw new Error("Vorschau: Nachrichten-Abruf ist ausgeschaltet.");
        }) as typeof fetch,
      }
    : {}),
});
if (config.preview)
  console.warn("VORSCHAU: keine Pushes, kein Google, keine Hintergrundabrufe, kein Mistral.");

// Einmalige Datenübernahme des Umbaus „Nachtglas“ (Feats → Kochbuch/Listen/Notizen, Dokument-Bereiche)
const umbau = migrateUmbau(services);
if (!umbau.skipped) console.log("Umbau Nachtglas: Daten übernommen", umbau);

if (config.requireTailscale && config.allowedLogins.length === 0) {
  console.warn(
    "Achtung: Tailscale-Prüfung aktiv, aber COCKPIT_ALLOWED_LOGINS ist leer — alle Anfragen werden abgelehnt.",
  );
}

// Hintergrundpflege: Markdown-Spiegel abgleichen, fehlende Vektoren nachholen, Papierkorb leeren.
services.knowledge.syncMirror();
const maintenance = () => {
  const purged = services.purgeExpiredTrash();
  if (purged > 0) console.log(`Papierkorb: ${purged} Notiz(en) endgültig gelöscht`);
  const moved = services.contracts.refreshDue();
  if (moved > 0) console.log(`Verträge: ${moved} Frist(en) auf die nächste Laufzeit verschoben`);
  void services.knowledge.embedPending();
};
maintenance();
services.documentReader.resume();
setInterval(maintenance, 60 * 60 * 1000).unref();

// Google-Kalender: Änderungen stoßen den Abgleich an, zusätzlich alle 10 Minuten
services.calendarSync.autoKick = !config.preview;
const googleSync = () =>
  services.calendarSync
    .run()
    .catch((e) => console.error("Google-Abgleich:", e instanceof Error ? e.message : e));
if (!config.preview) {
  setTimeout(googleSync, 15_000).unref();
  setInterval(googleSync, 10 * 60 * 1000).unref();
}

// Mails: alle 15 Minuten neue Kopfdaten holen (ohne Push; Kurzfassungen kommen später)
const mailSync = () =>
  services.mails
    .sync({ force: true })
    .then(() => services.mailDigest.morning())
    .catch((e) => console.error("Mail-Abruf:", e instanceof Error ? e.message : e));
if (!config.preview) {
  setTimeout(mailSync, 25_000).unref();
  setInterval(mailSync, 15 * 60 * 1000).unref();
}

// Nachrichten (tagesschau): alle 30 Minuten, nach Fehlern mit wachsender Pause
const newsSync = () =>
  services.news
    .refresh()
    .catch((e) => console.error("Nachrichten:", e instanceof Error ? e.message : e));
if (!config.preview) {
  setTimeout(newsSync, 35_000).unref();
  setInterval(newsSync, 30 * 60 * 1000).unref();
}

// Benachrichtigungen: jede Minute prüfen, ob etwas fällig ist (das Protokoll verhindert Doppeltes)
const notify = () => {
  void services.notifications.tick(new Date());
};
if (!config.preview) {
  setTimeout(notify, 20_000).unref();
  setInterval(notify, 60 * 1000).unref();
}

// Standard nur localhost; von außen kommt ausschließlich `tailscale serve` heran. Im Container ist der Host 0.0.0.0,
// veröffentlicht wird der Port aber nur auf 127.0.0.1 des Servers (docker-compose.yml).
serve(
  {
    fetch: createApp({ config, db, embedder, services }).fetch,
    port: config.port,
    hostname: config.host,
  },
  (info) =>
    console.log(`Cockpit-Server läuft auf http://${config.host}:${info.port} (${config.env})`),
);
