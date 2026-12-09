import { join } from "node:path";
import type { Today } from "@cockpit/shared";
import { ChatStore } from "./chat/history.js";
import { OpenRouterAccount } from "./chat/openrouter-account.js";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { CalendarSync } from "./google/calendar-sync.js";
import { GoogleClient } from "./google/client.js";
import { GmailService } from "./google/gmail.js";
import { noSuggester, type Suggester } from "./lib/doc-suggest.js";
import type { Embedder } from "./lib/embeddings.js";
import type { MailClassifier } from "./lib/mail-ai.js";
import type { TextReader } from "./lib/pdf-text.js";
import { noTranscriber, type Transcriber } from "./lib/stt.js";
import { addDays, todayIn } from "./lib/time.js";
import { ActivityService } from "./modules/activity.js";
import { ContractService } from "./modules/contracts.js";
import { CookbookService } from "./modules/cookbook.js";
import { DocumentReader } from "./modules/document-reader.js";
import { DiskStore, DocumentService, MemoryStore } from "./modules/documents.js";
import { EventService } from "./modules/events.js";
import { KnowledgeService } from "./modules/knowledge.js";
import { ListService } from "./modules/lists.js";
import { MailCleanupService } from "./modules/mail-cleanup.js";
import { MailDigestService, type MailDigestWriter } from "./modules/mail-digest.js";
import { MailProposalService } from "./modules/mail-proposals.js";
import { MailService } from "./modules/mails.js";
import { NewsService } from "./modules/news.js";
import { NoteService } from "./modules/notes.js";
import { NotificationScheduler } from "./modules/notifications.js";
import { ProposalService } from "./modules/proposals.js";
import { type PushSender, PushService, webPushSender } from "./modules/push.js";
import { ReminderService } from "./modules/reminders.js";
import { ResearchService } from "./modules/research.js";
import { RulesService } from "./modules/rules.js";
import { ShareService } from "./modules/share.js";
import { ShoppingService } from "./modules/shopping.js";
import { TodoService } from "./modules/todos.js";
import { getSetting } from "./settings.js";

export interface ServiceDeps {
  config: Pick<Config, "timeZone" | "dataDir"> &
    Partial<
      Pick<
        Config,
        | "googleClientId"
        | "googleClientSecret"
        | "googleRedirectUri"
        | "secretKey"
        | "openrouterApiKey"
        | "creditWarnUsd"
        | "braveApiKey"
        | "preview"
      >
    >;
  db: Db;
  embedder: Embedder;
  /** Für Tests: Nachbau von Google statt echtem Netzwerk */
  googleFetch?: typeof fetch;
  /** Kurzfassung und Einstufung von Mails (Mistral); ohne: keine Kurzfassungen, kein Mail-Push */
  mailClassifier?: MailClassifier;
  /** Schreibt „Heute im Postfach“ (Mistral); ohne: nur Zeilen aus dem Code */
  digestWriter?: MailDigestWriter;
  /** Für Tests: Nachbau der tagesschau-Schnittstelle */
  newsFetch?: typeof fetch;
  /** Für Tests: Nachbau von OpenRouter statt echtem Netzwerk */
  openrouterFetch?: typeof fetch;
  /** Texterkennung und Modell für Dokumente (ohne Angabe: kein Lesen) */
  reading?: { reader: TextReader; suggester: Suggester };
  /** Spracherkennung (ohne Angabe: Sprachnachrichten aus) */
  transcriber?: Transcriber;
  /** Für Tests: Nachbau des Push-Versands */
  pushSender?: PushSender;
  /** Für Tests: Nachbau von Brave und vom Seitenabruf der Recherche */
  research?: Pick<ConstructorParameters<typeof ResearchService>[0], "braveFetch" | "web" | "now">;
}

const noTextReader: TextReader = {
  async read() {
    throw new Error("Texterkennung ist nicht eingerichtet");
  },
};

export function createServices({
  config,
  db,
  embedder,
  googleFetch,
  openrouterFetch,
  reading,
  transcriber,
  pushSender,
  research: researchTest,
  mailClassifier,
  digestWriter,
  newsFetch,
}: ServiceDeps) {
  const openrouter = new OpenRouterAccount(
    config.openrouterApiKey,
    config.creditWarnUsd ?? 1,
    openrouterFetch,
  );
  const google = new GoogleClient(
    {
      googleClientId: config.googleClientId,
      googleClientSecret: config.googleClientSecret,
      googleRedirectUri: config.googleRedirectUri ?? "",
      secretKey: config.secretKey,
    },
    db,
    googleFetch,
  );
  const mirrorDir = config.dataDir === ":memory:" ? null : join(config.dataDir, "wissen");
  const todos = new TodoService(db, config.timeZone);
  const shopping = new ShoppingService(db);
  const events = new EventService(db);
  const gmail = new GmailService(google);
  const mailProposals = new MailProposalService(db, todos, events, config.timeZone);
  const mails = new MailService(db, google, gmail, mailClassifier ?? null, mailProposals);
  const mailDigest = new MailDigestService(
    db,
    digestWriter ?? null,
    config.timeZone,
    () => getSetting(db, "assistant").name,
  );
  const mailCleanup = new MailCleanupService(db, google, gmail);
  const news = new NewsService(
    db,
    config.dataDir === ":memory:" ? null : join(config.dataDir, "nachrichten-bilder"),
    newsFetch,
  );
  const reminders = new ReminderService(db, config.timeZone);
  const chatStore = new ChatStore(db);
  const calendarSync = new CalendarSync(db, google, events, config.timeZone);
  events.onChange = () => calendarSync.kick();
  const documents = new DocumentService(
    db,
    config.dataDir === ":memory:"
      ? new MemoryStore()
      : new DiskStore(join(config.dataDir, "dokumente")),
  );
  const contracts = new ContractService(db, todos, events, config.timeZone);
  const documentReader = new DocumentReader(
    db,
    documents,
    reading?.reader ?? noTextReader,
    reading?.suggester ?? noSuggester,
  );
  documents.onCreated = (id) => documentReader.enqueue(id);
  const rules = new RulesService(db, config.dataDir === ":memory:" ? null : config.dataDir);
  const knowledge = new KnowledgeService(db, embedder, mirrorDir);
  const lists = new ListService(db);
  const notes = new NoteService(db);
  const cookbook = new CookbookService(db);
  const proposals = new ProposalService(db);
  const research = new ResearchService({
    db,
    proposals,
    knowledge,
    timeZone: config.timeZone,
    braveKey: config.braveApiKey,
    ...researchTest,
  });
  const push = new PushService(db, config.secretKey, pushSender ?? webPushSender);
  const share = new ShareService(db, documents, push, transcriber ?? noTranscriber);
  const notifications = new NotificationScheduler({
    db,
    push,
    todos,
    events,
    contracts,
    mails,
    reminders,
    cookbook,
    chat: chatStore,
    timeZone: config.timeZone,
  });
  const activity = new ActivityService(db, {
    todo: todos.adapter,
    shopping_item: shopping.adapter,
    knowledge_note: knowledge.adapter,
    event: events.adapter,
    contract: contracts.adapter,
    list: lists.listAdapter,
    list_item: lists.itemAdapter,
    note: notes.adapter,
    recipe: cookbook.recipeAdapter,
    meal: cookbook.mealAdapter,
    mail_sender: mails.senderAdapter,
    mail_archive: mailCleanup.adapter,
    reminder: reminders.adapter,
  });

  const today = (): Today => {
    const date = todayIn(config.timeZone);
    const due = todos.dueUntil(date);
    return {
      date,
      overdue: due.overdue,
      dueToday: due.today,
      upcoming: todos.upcoming(date, 7),
      eventsToday: events.list(date, date),
      eventsUpcoming: events.list(addDays(date, 1), addDays(date, 7)),
      shoppingOpen: shopping.openCount(),
      recentKnowledge: knowledge.recent(3),
    };
  };

  /** Täglich: Papierkorb leeren (endgültig, inkl. Protokoll-Inhalte). */
  const purgeExpiredTrash = (now = new Date()): number => {
    const ids = knowledge.expiredTrash(now);
    for (const id of ids) {
      knowledge.hardDelete(id);
      activity.redactEntity("knowledge_note", id);
    }
    return ids.length;
  };

  return {
    todos,
    shopping,
    events,
    documents,
    transcriber: transcriber ?? noTranscriber,
    push,
    notifications,
    lists,
    notes,
    cookbook,
    db,
    proposals,
    research,
    contracts,
    documentReader,
    openrouter,
    google,
    gmail,
    mails,
    mailProposals,
    mailDigest,
    reminders,
    share,
    chatStore,
    news,
    mailCleanup,
    calendarSync,
    knowledge,
    rules,
    activity,
    today,
    purgeExpiredTrash,
    timeZone: config.timeZone,
    dataDir: config.dataDir,
    preview: config.preview ?? false,
  };
}

export type Services = ReturnType<typeof createServices>;
