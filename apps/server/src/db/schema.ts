import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Zeitstempel: ISO-Strings in UTC. Kalenderdaten (Fälligkeit): "YYYY-MM-DD" in Europe/Berlin.
const createdAt = () =>
  text("created_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const chatSessions = sqliteTable("chat_sessions", {
  id: text("id").primaryKey(),
  title: text("title"),
  createdAt: createdAt(),
  archivedAt: text("archived_at"),
});

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
    partsJson: text("parts_json").notNull(),
    formatVersion: integer("format_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_session_seq").on(t.sessionId, t.seq)],
);

export const todos = sqliteTable(
  "todos",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    notes: text("notes"),
    dueDate: text("due_date"),
    priority: integer("priority").notNull().default(0),
    recurrenceJson: text("recurrence_json"),
    doneAt: text("done_at"),
    source: text("source").notNull().default("manuell"),
    /** Folge-Aufgabe einer wiederkehrenden Aufgabe: verweist auf die erledigte Vorgängerin. */
    spawnedFromId: text("spawned_from_id"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (t) => [index("todos_open").on(t.doneAt, t.deletedAt, t.dueDate)],
);

export const shoppingItems = sqliteTable(
  "shopping_items",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    section: text("section").notNull().default("Sonstiges"),
    quantity: text("quantity"),
    checkedAt: text("checked_at"),
    /** Aus der Liste entfernt, bleibt aber als Historie für „häufige Artikel“. */
    clearedAt: text("cleared_at"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("shopping_active").on(t.clearedAt)],
);

export const knowledgeNotes = sqliteTable(
  "knowledge_notes",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    bodyMd: text("body_md").notNull(),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
    /** Papierkorb: nach 30 Tagen endgültig gelöscht. */
    trashedAt: text("trashed_at"),
  },
  (t) => [uniqueIndex("knowledge_notes_slug").on(t.slug)],
);

/** Textabschnitte für die Suche. id ist zugleich rowid in knowledge_fts und knowledge_vec. */
export const knowledgeChunks = sqliteTable(
  "knowledge_chunks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    noteId: text("note_id")
      .notNull()
      .references(() => knowledgeNotes.id, { onDelete: "cascade" }),
    ord: integer("ord").notNull(),
    text: text("text").notNull(),
    embeddingModel: text("embedding_model"),
    embeddedAt: text("embedded_at"),
  },
  (t) => [index("knowledge_chunks_note").on(t.noteId)],
);

/** Ein Eintrag pro KI-Aktion (Tool-Aufruf). */
export const toolLog = sqliteTable(
  "tool_log",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id"),
    tool: text("tool").notNull(),
    category: text("category").notNull(),
    inputJson: text("input_json").notNull(),
    approval: text("approval").notNull(),
    summary: text("summary").notNull(),
    createdAt: createdAt(),
    undoneAt: text("undone_at"),
  },
  (t) => [index("tool_log_created").on(t.createdAt)],
);

/** Was eine KI-Aktion an welchem Objekt geändert hat (Vorher/Nachher) — Basis für Rückgängig. */
export const toolLogChanges = sqliteTable(
  "tool_log_changes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    logId: text("log_id")
      .notNull()
      .references(() => toolLog.id, { onDelete: "cascade" }),
    entityType: text("entity_type", {
      enum: [
        "todo",
        "shopping_item",
        "knowledge_note",
        "event",
        "contract",
        "home_layout",
        "feat",
        "collection",
        "collection_record",
        "feat_rule",
        // ab dem Umbau „Nachtglas“ (die Typen darüber bleiben für alte Protokolle)
        "list",
        "list_item",
        "note",
        "recipe",
        "meal",
        "mail_sender",
        "mail_archive",
        "reminder",
      ],
    }).notNull(),
    entityId: text("entity_id").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
  },
  (t) => [
    index("tool_log_changes_log").on(t.logId),
    index("tool_log_changes_entity").on(t.entityType, t.entityId),
  ],
);

/** Verbrauch pro Chat-Anfrage (Tokens und Kosten laut OpenRouter; Kosten null, wenn nicht geliefert). */
export const chatUsage = sqliteTable(
  "chat_usage",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id"),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: real("cost_usd"),
    createdAt: createdAt(),
  },
  (t) => [index("chat_usage_created").on(t.createdAt)],
);

/** Erinnerungen auf Zuruf („erinner mich morgen um 9 an …“): kommen als Push und als Nachricht im Chat */
export const reminders = sqliteTable(
  "reminders",
  {
    id: text("id").primaryKey(),
    text: text("text").notNull(),
    /** Zeitpunkt (ISO, UTC) */
    remindAt: text("remind_at").notNull(),
    /** offen oder gesendet (dann mit sentAt) */
    sentAt: text("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [index("reminders_due").on(t.sentAt, t.remindAt)],
);

/**
 * Vom iPhone geteilt (Kurzbefehl „An Frieda“ → POST /api/teilen). Text und Links liegen hier, Fotos und PDFs als
 * Dokument in der Ablage. Beim nächsten Öffnen der App hängt der neueste offene Eintrag am Chat (openedAt).
 */
export const sharedItems = sqliteTable(
  "shared_items",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["text", "link", "datei", "sprache"] }).notNull(),
    title: text("title"),
    text: text("text"),
    url: text("url"),
    documentId: text("document_id"),
    openedAt: text("opened_at"),
    createdAt: createdAt(),
  },
  (t) => [index("shared_items_open").on(t.openedAt, t.createdAt)],
);

/** Meldungen der tagesschau (Etappe 9): vom Server alle 30 Minuten geholt, nach drei Tagen aufgeräumt */
export const newsItems = sqliteTable(
  "news_items",
  {
    /** sophoraId der tagesschau */
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    teaser: text("teaser").notNull(),
    topline: text("topline"),
    /** ISO mit Zeitzone */
    date: text("date").notNull(),
    url: text("url").notNull(),
    ressort: text("ressort").notNull(),
    /** Bundesland 1–16, wenn bei der Regionalabfrage dabei */
    region: integer("region"),
    /** Platz auf der Startseite der tagesschau (kleiner = wichtiger); null: nicht (mehr) dort */
    homeRank: integer("home_rank"),
    breaking: integer("breaking", { mode: "boolean" }).notNull().default(false),
    imageUrl: text("image_url"),
    /** Dateiname im lokalen Bilder-Zwischenspeicher */
    imageFile: text("image_file"),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [index("news_items_date").on(t.date)],
);

/** Gemerkte Meldungen: eigene Kopie, damit sie nach dem Aufräumen bleibt */
export const newsSaved = sqliteTable("news_saved", {
  id: text("id").primaryKey(),
  itemJson: text("item_json").notNull(),
  savedAt: createdAt(),
});

/** Von der Assistentin geschriebene Texte (Tagesbriefing, Wochenrückblick), ein Text pro Zeitraum. */
export const generatedTexts = sqliteTable(
  "generated_texts",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["briefing", "review", "mails"] }).notNull(),
    /** Briefing: Datum (JJJJ-MM-TT); Rückblick: ISO-Woche (JJJJ-Www) */
    period: text("period").notNull(),
    text: text("text").notNull(),
    model: text("model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("generated_texts_period").on(t.kind, t.period)],
);

/** Termine des eigenen Kalenders. Daten als JJJJ-MM-TT, Uhrzeiten als HH:MM (Europe/Berlin), keine UTC-Umrechnung. */
export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    notes: text("notes"),
    location: text("location"),
    startDate: text("start_date").notNull(),
    /** Ganztägig: letzter Tag (inklusive); mit Uhrzeit: immer gleich startDate */
    endDate: text("end_date").notNull(),
    allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
    startTime: text("start_time"),
    endTime: text("end_time"),
    recurrenceJson: text("recurrence_json"),
    /** manuell | chat | google (google = aus einem anderen Google-Kalender gelesen, nur lesbar) */
    source: text("source").notNull().default("manuell"),
    /** Id des gespiegelten Termins im Google-Kalender „Cockpit“ (später) */
    externalId: text("external_id"),
    /** Name des Google-Kalenders, aus dem ein nur lesbarer Termin stammt (source = google) */
    externalCalendar: text("external_calendar"),
    deletedAt: text("deleted_at"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("events_start").on(t.startDate)],
);

/** Verbindung zu Google (eine Zeile). Tokens sind verschlüsselt (AES-256-GCM, Schlüssel aus der .env). */
export const googleAuth = sqliteTable("google_auth", {
  id: text("id").primaryKey(),
  email: text("email"),
  scopes: text("scopes").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  accessTokenEnc: text("access_token_enc"),
  accessExpiresAt: text("access_expires_at"),
  connectedAt: text("connected_at").notNull(),
});

/** Welcher Cockpit-Termin entspricht welchem Termin im Google-Kalender „Cockpit“ (Zustand des Abgleichs). */
export const googleEventMap = sqliteTable("google_event_map", {
  eventId: text("event_id").primaryKey(),
  googleId: text("google_id").notNull(),
  /** Hash der zuletzt übertragenen Daten, damit unveränderte Termine nicht erneut gesendet werden */
  hash: text("hash").notNull(),
  syncedAt: text("synced_at").notNull(),
});

/** Abgelegte Dokumente (Originale als PDF im Dateispeicher, hier nur die Angaben dazu). */
export const documents = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull().default("sonstiges"),
    /** Privat: Frieda liest den Inhalt nie */
    private: integer("private", { mode: "boolean" }).notNull().default(false),
    /** Pfad der PDF-Datei relativ zum Dokumentenordner */
    filePath: text("file_path").notNull(),
    pageCount: integer("page_count").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    /** Prüfsumme der hochgeladenen Bytes (für spätere Dublettenprüfung) */
    sha256: text("sha256").notNull(),
    /** Gelesener Text (PDF-Textebene oder OCR), Seiten durch Formfeed (\f) getrennt; nur für die Suche in der Oberfläche */
    text: text("text"),
    readStatus: text("read_status").notNull().default("neu"),
    readError: text("read_error"),
    suggestionJson: text("suggestion_json"),
    /** Absender in der einheitlichen Schreibweise (damit derselbe Absender immer gleich heißt) */
    sender: text("sender"),
    /** Person in einheitlicher Schreibweise (bei Lohnabrechnungen der Arbeitnehmer) */
    person: text("person"),
    /** Ordner der Dateiablage (Wohnen, Versicherung, …); löst `category` ab */
    area: text("area").notNull().default("sonstiges"),
    /** Erscheint im Sammelordner „Steuer“ */
    taxRelevant: integer("tax_relevant", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("documents_category").on(t.category), index("documents_sha").on(t.sha256)],
);

/** Verträge mit bestätigten Daten. Fristen erzeugen ein Todo und einen ganztägigen Termin (Quelle „vertrag“). */
export const contracts = sqliteTable(
  "contracts",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id"),
    provider: text("provider").notNull(),
    title: text("title"),
    contractNumber: text("contract_number"),
    costCents: integer("cost_cents"),
    costInterval: text("cost_interval"),
    startDate: text("start_date"),
    termMonths: integer("term_months"),
    noticeValue: integer("notice_value"),
    noticeUnit: text("notice_unit"),
    renewMonths: integer("renew_months"),
    cancelByFixed: text("cancel_by_fixed"),
    notes: text("notes"),
    status: text("status").notNull().default("laeuft"),
    /** Berechnete Werte (werden bei jeder Änderung neu bestimmt) */
    endsOn: text("ends_on"),
    cancelBy: text("cancel_by"),
    cancelByComputed: integer("cancel_by_computed", { mode: "boolean" }).notNull().default(false),
    todoId: text("todo_id"),
    eventId: text("event_id"),
    deletedAt: text("deleted_at"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("contracts_cancel_by").on(t.cancelBy)],
);

/** Geräte, die Benachrichtigungen (Web Push) empfangen. Die Adresse zeigt auf Apples/Googles Push-Dienst. */
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: text("id").primaryKey(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  /** Gerätename zur Anzeige (z. B. „iPhone, Home-Bildschirm-App“) */
  label: text("label").notNull(),
  createdAt: createdAt(),
  lastSuccessAt: text("last_success_at"),
  lastError: text("last_error"),
  failures: integer("failures").notNull().default(0),
});

/**
 * Gesendete Benachrichtigungen: verhindert, dass dieselbe Meldung zweimal kommt (auch nach einem Neustart).
 * `refKey` beschreibt die Meldung eindeutig, z. B. das Datum des Tagesüberblicks oder Vertrag + Frist + Stufe.
 */
export const notificationLog = sqliteTable(
  "notification_log",
  {
    id: text("id").primaryKey(),
    kind: text("kind", {
      enum: ["overview", "event", "deadline", "reminder", "mealask"],
    }).notNull(),
    refKey: text("ref_key").notNull(),
    sentAt: text("sent_at").notNull(),
    /** Zahl der Geräte, die die Meldung erreicht hat */
    devices: integer("devices").notNull(),
  },
  (t) => [uniqueIndex("notification_log_ref").on(t.kind, t.refKey)],
);

/** Ordner der Navigation (Ebene 1). `pinnedBottom` = Kladde (unten abgesetzt). */
export const folders = sqliteTable("folders", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  icon: text("icon").notNull(),
  parentId: text("parent_id"),
  position: integer("position").notNull(),
  pinnedBottom: integer("pinned_bottom", { mode: "boolean" }).notNull().default(false),
});

/** Bereiche der App: eingebaute (Todos, Kalender …) und später von der Assistentin angelegte (adaptive) Feats. */
export const feats = sqliteTable(
  "feats",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["builtin", "adaptive"] }).notNull(),
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    icon: text("icon").notNull(),
    /** null = Ebene 1 (Home, Kalender) */
    folderId: text("folder_id"),
    position: integer("position").notNull(),
    archivedAt: text("archived_at"),
    createdBy: text("created_by", { enum: ["user", "assistant"] }).notNull(),
    createdAt: createdAt(),
    private: integer("private", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("feats_folder").on(t.folderId, t.position)],
);

/** Widgets auf dem Home; Handy und Desktop haben getrennte Positionen. */
export const homeWidgets = sqliteTable("home_widgets", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  source: text("source").notNull(),
  config: text("config").notNull(),
  size: text("size").notNull(),
  positionPhone: integer("position_phone").notNull(),
  positionDesktop: integer("position_desktop").notNull(),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
  visibility: text("visibility").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Definition eines adaptiven Feats (Felder, Ansichten, Seitenaufbau) als JSON; je Feat genau eine. */
export const collections = sqliteTable("collections", {
  id: text("id").primaryKey(),
  featId: text("feat_id").notNull().unique(),
  definition: text("definition").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
});

/** Jede gespeicherte Änderung der Definition (Version 1 = Anlegen). */
export const collectionVersions = sqliteTable(
  "collection_versions",
  {
    id: text("id").primaryKey(),
    collectionId: text("collection_id").notNull(),
    version: integer("version").notNull(),
    definition: text("definition").notNull(),
    changeClass: text("change_class"),
    createdAt: createdAt(),
    createdBy: text("created_by", { enum: ["user", "assistant"] }).notNull(),
  },
  (t) => [uniqueIndex("collection_versions_cv").on(t.collectionId, t.version)],
);

/** Einträge eines Feats; Werte als JSON mit Feld-IDs als Schlüssel. Löschen setzt nur `deleted_at`. */
export const collectionRecords = sqliteTable(
  "collection_records",
  {
    id: text("id").primaryKey(),
    collectionId: text("collection_id").notNull(),
    values: text("values").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
  },
  (t) => [index("collection_records_cd").on(t.collectionId, t.deletedAt)],
);

/** Vorschläge der Assistentin, die als Karte im Chat erscheinen und erst durch einen Klick wirken. */
export const chatProposals = sqliteTable(
  "chat_proposals",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    sessionId: text("session_id"),
    payload: text("payload").notNull(),
    status: text("status", { enum: ["open", "accepted", "declined"] })
      .notNull()
      .default("open"),
    result: text("result"),
    createdAt: text("created_at").notNull(),
    decidedAt: text("decided_at"),
  },
  (t) => [index("chat_proposals_kind").on(t.kind, t.status)],
);

/** Nutzungssignale für das Home: welches Widget wie oft geöffnet oder bedient wurde (bleibt auf dem Server). */
export const usageEvents = sqliteTable(
  "usage_events",
  {
    id: text("id").primaryKey(),
    widgetId: text("widget_id").notNull(),
    kind: text("kind", { enum: ["open", "act"] }).notNull(),
    at: text("at").notNull(),
  },
  (t) => [index("usage_events_widget").on(t.widgetId, t.at)],
);

/** Wenn-Dann-Regeln eines Feats (Auslöser und Aktionen als JSON). */
export const featRules = sqliteTable(
  "feat_rules",
  {
    id: text("id").primaryKey(),
    featId: text("feat_id").notNull(),
    name: text("name").notNull(),
    definition: text("definition").notNull(),
    paused: integer("paused", { mode: "boolean" }).notNull().default(false),
    dailyLimit: integer("daily_limit").notNull().default(10),
    createdBy: text("created_by", { enum: ["user", "assistant"] }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("feat_rules_feat").on(t.featId)],
);

/** Jede Ausführung (oder Auslassung) einer Regel. `deferred` = Meldung wartet auf das Ende der Ruhezeit. */
export const featRuleRuns = sqliteTable(
  "feat_rule_runs",
  {
    id: text("id").primaryKey(),
    ruleId: text("rule_id").notNull(),
    at: text("at").notNull(),
    day: text("day").notNull(),
    recordId: text("record_id"),
    result: text("result", { enum: ["ok", "skipped_limit", "error", "deferred"] }).notNull(),
    activityId: text("activity_id"),
    message: text("message"),
    payload: text("payload"),
  },
  (t) => [index("feat_rule_runs_rule").on(t.ruleId, t.day)],
);

/** Eigene Vorlagen: ein Feat ohne Einträge, als Gerüst für neue Feats. */
export const featTemplates = sqliteTable("feat_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  icon: text("icon").notNull(),
  folderKey: text("folder_key").notNull(),
  definition: text("definition").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Wünsche an den Katalog: was die Assistentin (noch) nicht kann. */
export const catalogWishes = sqliteTable("catalog_wishes", {
  id: text("id").primaryKey(),
  text: text("text").notNull(),
  createdAt: text("created_at").notNull(),
});

// ---------- Umbau „Nachtglas“ (2026-11) ----------
// Veraltet, ohne nutzenden Code, bleiben bis nach der Rückweg-Frist im Schema: folders, feats, home_widgets,
// collections, collection_versions, collection_records, feat_rules, feat_rule_runs, feat_templates,
// catalog_wishes, usage_events sowie documents.category.

/** Eigene Listen (z. B. „Packliste Urlaub“); Todos und Einkauf haben eigene Tabellen. */
export const lists = sqliteTable("lists", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  createdAt: createdAt(),
  updatedAt: text("updated_at").notNull(),
});

export const listItems = sqliteTable(
  "list_items",
  {
    id: text("id").primaryKey(),
    listId: text("list_id").notNull(),
    text: text("text").notNull(),
    doneAt: text("done_at"),
    position: integer("position").notNull(),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("list_items_list").on(t.listId, t.position)],
);

/** Sichtbare Notizen (anders als das Gedächtnis `knowledge_notes`, das Frieda pflegt). */
export const notes = sqliteTable("notes", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  createdAt: createdAt(),
  updatedAt: text("updated_at").notNull(),
});

/** Kochbuch */
export const recipes = sqliteTable("recipes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** Hauptgericht, Frühstück, Snack, Dessert, Gebäck, Beilage */
  kind: text("kind"),
  servings: integer("servings"),
  totalMinutes: integer("total_minutes"),
  /** Eine Zutat je Zeile */
  ingredients: text("ingredients").notNull().default(""),
  /** Ein Schritt je Zeile, Abschnitte als „## Titel“ */
  steps: text("steps").notNull().default(""),
  sourceUrl: text("source_url"),
  /** 1 bis 5 */
  rating: integer("rating"),
  notes: text("notes").notNull().default(""),
  lastCookedOn: text("last_cooked_on"),
  cookedCount: integer("cooked_count").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: text("updated_at").notNull(),
});

/** Wochenplan: ein Essen an einem Tag, mit oder ohne Rezept aus dem Kochbuch. */
export const mealPlan = sqliteTable(
  "meal_plan",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    dish: text("dish").notNull(),
    recipeId: text("recipe_id"),
    servings: integer("servings"),
    cooked: integer("cooked", { mode: "boolean" }).notNull().default(false),
    feedback: text("feedback"),
    createdAt: createdAt(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("meal_plan_date").on(t.date)],
);

/** Postfächer (Gmail, später Proton). Zugriff regelt, was die Assistentin darf; Tom sieht in der App alles. */
export const mailAccounts = sqliteTable("mail_accounts", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["gmail", "proton"] }).notNull(),
  name: text("name").notNull(),
  /** Farbschlüssel (Token `--acc-<farbe>`), ohne Angabe nach Art */
  color: text("color"),
  /** Adresse des Postfachs; wechselt sie (anderes Google-Konto), beginnt der Abruf neu */
  address: text("address"),
  include: integer("include", { mode: "boolean" }).notNull().default(true),
  access: text("access", { enum: ["lesen", "kopf", "nichts"] })
    .notNull()
    .default("lesen"),
  /** Abruf-Cursor: bei Gmail die historyId, bei IMAP später UID */
  cursor: text("cursor"),
  uidvalidity: text("uidvalidity"),
  lastFetchAt: text("last_fetch_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
});

/** Abgerufene Mails: nur Kopfdaten, der Text wird beim Öffnen frisch geholt und nicht gespeichert. */
export const mails = sqliteTable(
  "mails",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => mailAccounts.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    threadId: text("thread_id"),
    uidvalidity: text("uidvalidity"),
    from: text("from_header").notNull(),
    subject: text("subject").notNull(),
    date: text("date").notNull(),
    read: integer("read", { mode: "boolean" }).notNull().default(false),
    /** Kurzfassung und Einstufung durch Mistral (fremder Text): offen, fertig, aus (nicht erlaubt), fehler */
    aiState: text("ai_state", { enum: ["offen", "fertig", "aus", "fehler"] })
      .notNull()
      .default("offen"),
    summary: text("summary"),
    important: integer("important", { mode: "boolean" }),
    reason: text("reason"),
    /** Woher „wichtig“ kommt: Modell oder Absender-Liste */
    importantBy: text("important_by", { enum: ["modell", "liste"] }),
    /** Push: nie (z. B. Erstabruf), wartet (bis eingestuft), gesendet */
    pushState: text("push_state", { enum: ["nie", "wartet", "gesendet"] })
      .notNull()
      .default("nie"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("mails_account_external").on(t.accountId, t.externalId),
    index("mails_date").on(t.date),
  ],
);

/** Vorschläge aus Mails (Frist, Termin, Todo …), gefüllt ab Etappe 8c. */
export const mailProposals = sqliteTable(
  "mail_proposals",
  {
    id: text("id").primaryKey(),
    mailId: text("mail_id")
      .notNull()
      .references(() => mails.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    label: text("label").notNull(),
    payload: text("payload", { mode: "json" }),
    status: text("status", { enum: ["offen", "ja", "nein"] })
      .notNull()
      .default("offen"),
    createdAt: createdAt(),
  },
  (t) => [index("mail_proposals_mail").on(t.mailId)],
);

/** Absender-Liste „immer/nie wichtig“: Adresse (a@b.de) oder Domain (b.de); gilt vor dem Modell */
export const mailSenders = sqliteTable("mail_senders", {
  id: text("id").primaryKey(),
  pattern: text("pattern").notNull().unique(),
  verdict: text("verdict", { enum: ["immer", "nie"] }).notNull(),
  createdAt: createdAt(),
});

/** Aufräumen: welche Mails Cockpit archiviert hat (für Rückgängig: Posteingang wieder setzen) */
export const mailArchives = sqliteTable("mail_archives", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => mailAccounts.id, { onDelete: "cascade" }),
  externalIds: text("external_ids", { mode: "json" }).$type<string[]>().notNull(),
  groups: text("groups", { mode: "json" }).$type<string[]>().notNull(),
  /** archiviert, zurueck (wieder im Posteingang) */
  state: text("state", { enum: ["archiviert", "zurueck"] }).notNull(),
  error: text("error"),
  createdAt: createdAt(),
});
