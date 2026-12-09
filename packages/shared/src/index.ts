import { z } from "zod";

// ---------- Allgemein ----------

export const HealthSchema = z.object({
  status: z.literal("ok"),
  name: z.string(),
  time: z.string(),
});
export type Health = z.infer<typeof HealthSchema>;

/** Kalenderdatum "YYYY-MM-DD" (Europe/Berlin). */
export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum als JJJJ-MM-TT");

// ---------- Todos ----------

export const RecurrenceSchema = z.object({
  freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
  interval: z.number().int().min(1).max(365).default(1),
  anchorDay: z.number().int().min(1).max(31).optional(),
});
export type Recurrence = z.infer<typeof RecurrenceSchema>;

export const TodoSchema = z.object({
  id: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  dueDate: IsoDateSchema.nullable(),
  priority: z.number().int().min(0).max(3),
  recurrence: RecurrenceSchema.nullable(),
  doneAt: z.string().nullable(),
  source: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Todo = z.infer<typeof TodoSchema>;

export const TodoCreateSchema = z.object({
  title: z.string().trim().min(1).max(300),
  notes: z.string().max(5000).nullish(),
  dueDate: IsoDateSchema.nullish(),
  priority: z.number().int().min(0).max(3).optional(),
  recurrence: RecurrenceSchema.nullish(),
});
export type TodoCreate = z.infer<typeof TodoCreateSchema>;

export const TodoPatchSchema = TodoCreateSchema.partial();
export type TodoPatch = z.infer<typeof TodoPatchSchema>;

// ---------- Einkauf ----------

export const SHOPPING_SECTIONS = [
  "Obst & Gemüse",
  "Brot & Backwaren",
  "Kühlung",
  "Fleisch & Fisch",
  "Tiefkühl",
  "Vorrat",
  "Getränke",
  "Drogerie",
  "Haushalt",
  "Sonstiges",
] as const;
export const ShoppingSectionSchema = z.enum(SHOPPING_SECTIONS);
export type ShoppingSection = z.infer<typeof ShoppingSectionSchema>;

export const ShoppingItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  section: z.string(),
  quantity: z.string().nullable(),
  checkedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ShoppingItem = z.infer<typeof ShoppingItemSchema>;

export const ShoppingAddSchema = z.object({
  name: z.string().trim().min(1).max(120),
  section: ShoppingSectionSchema.optional(),
  quantity: z.string().trim().max(60).nullish(),
});
export type ShoppingAdd = z.infer<typeof ShoppingAddSchema>;

// ---------- Dokumente ----------

export const DOCUMENT_CATEGORIES = [
  "vertrag",
  "versicherung",
  "beleg",
  "steuer",
  "amt",
  "gesundheit",
  "bank",
  "sonstiges",
] as const;
export const DocumentCategorySchema = z.enum(DOCUMENT_CATEGORIES);
export type DocumentCategory = z.infer<typeof DocumentCategorySchema>;

/** Ordner der Dateiablage (lösen die Kategorien ab). */
export const DOCUMENT_AREAS = [
  "wohnen",
  "versicherung",
  "gesundheit",
  "finanzen",
  "arbeit",
  "auto",
  "sonstiges",
] as const;
export const DocumentAreaSchema = z.enum(DOCUMENT_AREAS);
export type DocumentArea = z.infer<typeof DocumentAreaSchema>;
/** Diese Bereiche sind immer privat: Frieda liest dort nie */
export const PRIVATE_AREAS: readonly DocumentArea[] = ["gesundheit", "finanzen", "arbeit"];
/** Sammelordner: zeigen Dokumente aus allen Bereichen */
export const DOCUMENT_COLLECTIONS = ["rechnungen", "steuer"] as const;
export type DocumentCollection = (typeof DOCUMENT_COLLECTIONS)[number];

/**
 * Vorschlag des lokalen Modells: nur Benennung. Das Modell liefert Art, Absender und Datum; den Namen setzt
 * der Server nach festem Schema zusammen („2026-03-14 Rechnung Stadtwerke Beispiel“).
 */
export const DocumentSuggestionSchema = z.object({
  name: z.string(),
  category: DocumentCategorySchema,
  art: z.string().nullish(),
  sender: z.string().nullish(),
  /** Bei persönlichen Dokumenten (Lohnabrechnung): Name der Person, z. B. des Arbeitnehmers */
  person: z.string().nullish(),
  /** JJJJ-MM-TT oder JJJJ-MM, nur wenn im Dokument gefunden */
  date: z.string().nullish(),
  /** Teile des Namens, die sich nicht im Text bestätigen ließen und fehlen */
  missing: z.array(z.enum(["art", "sender", "date", "person"])).nullish(),
  /** Was das Modell geliefert hat (zum Prüfen, wenn ein Name nicht stimmt) */
  raw: z
    .object({
      art: z.string().nullish(),
      absender: z.string().nullish(),
      datum: z.string().nullish(),
      person: z.string().nullish(),
    })
    .nullish(),
  /** Vom Server aus dem vorgeschlagenen Namen abgeleitet (Vorschlagskarte „Ordner“ und „Steuerrelevant“) */
  area: DocumentAreaSchema.nullish(),
  taxRelevant: z.boolean().nullish(),
});
export type DocumentSuggestion = z.infer<typeof DocumentSuggestionSchema>;

export const DOCUMENT_READ_STATUS = ["neu", "liest", "gelesen", "fehler"] as const;
export type DocumentReadStatus = (typeof DOCUMENT_READ_STATUS)[number];

export const CONTRACT_STATUS = ["laeuft", "gekuendigt", "beendet"] as const;
export const ContractStatusSchema = z.enum(CONTRACT_STATUS);
export type ContractStatus = z.infer<typeof ContractStatusSchema>;
export const COST_INTERVALS = ["monat", "jahr", "einmalig"] as const;
export const NOTICE_UNITS = ["tage", "wochen", "monate"] as const;

/** Vertragsdaten, wie Tom sie bestätigt hat (nie vom Modell ungeprüft übernommen). */
export const ContractInputSchema = z.object({
  documentId: z.string().nullish(),
  provider: z.string().trim().min(1).max(120),
  title: z.string().trim().max(160).nullish(),
  contractNumber: z.string().trim().max(80).nullish(),
  costCents: z.number().int().min(0).nullish(),
  costInterval: z.enum(COST_INTERVALS).nullish(),
  startDate: IsoDateSchema.nullish(),
  termMonths: z.number().int().min(1).max(600).nullish(),
  noticeValue: z.number().int().min(0).max(999).nullish(),
  noticeUnit: z.enum(NOTICE_UNITS).nullish(),
  /** Verlängerung in Monaten, 0 oder leer = endet */
  renewMonths: z.number().int().min(0).max(600).nullish(),
  /** Kündigungsfrist als festes Datum, wenn sie bekannt ist (hat Vorrang vor der Berechnung) */
  cancelByFixed: IsoDateSchema.nullish(),
  notes: z.string().max(2000).nullish(),
});
export type ContractInput = z.infer<typeof ContractInputSchema>;

export const ContractPatchSchema = ContractInputSchema.partial().extend({
  status: ContractStatusSchema.optional(),
});
export type ContractPatch = z.infer<typeof ContractPatchSchema>;

export const ContractSchema = ContractInputSchema.required({ provider: true }).extend({
  id: z.string(),
  status: ContractStatusSchema,
  /** Ende der aktuellen Laufzeit (berechnet) */
  endsOn: z.string().nullable(),
  /** Bis dahin muss gekündigt sein */
  cancelBy: z.string().nullable(),
  /** true = aus Beginn, Laufzeit und Frist errechnet, false = von Tom genannt */
  cancelByComputed: z.boolean(),
  monthlyCents: z.number().int().nullable(),
  todoId: z.string().nullable(),
  eventId: z.string().nullable(),
  /** Zuletzt verstrichene Frist, wenn sich der Vertrag dadurch verlängert hat (berechnet, nicht gespeichert) */
  missedCancelBy: z.string().nullish(),
  createdAt: z.string(),
});
export type Contract = z.infer<typeof ContractSchema>;

// ---------- Mails ----------
export const MailAccessSchema = z.enum(["lesen", "kopf", "nichts"]);
/** lesen = Lesen & Entwürfe, kopf = nur Absender und Betreff, nichts = die Assistentin liest hier nicht mit */
export type MailAccess = z.infer<typeof MailAccessSchema>;
export const MailAccountPatchSchema = z
  .object({ include: z.boolean(), access: MailAccessSchema })
  .partial();

export interface MailAccount {
  id: string;
  kind: "gmail" | "proton";
  name: string;
  /** Farbschlüssel für das Token `--acc-<farbe>` */
  color: string;
  address: string | null;
  include: boolean;
  access: MailAccess;
  connected: boolean;
  unread: number;
  lastFetchAt: string | null;
  lastError: string | null;
}

export interface MailItem {
  id: string;
  accountId: string;
  /** ID im Postfach (bei Gmail die Nachrichten-ID für die Werkzeuge der Assistentin) */
  externalId: string;
  from: string;
  subject: string;
  /** ISO-Zeitpunkt */
  date: string;
  read: boolean;
  /** Kurzfassung und Einstufung durch Mistral: fremder Text, nur anzeigen */
  aiState: "offen" | "fertig" | "aus" | "fehler";
  summary: string | null;
  important: boolean | null;
  reason: string | null;
  importantBy: "modell" | "liste" | null;
}

export interface MailSenderRule {
  id: string;
  pattern: string;
  verdict: "immer" | "nie";
}

/** Vorschlag aus einer Mail; Datum und Uhrzeit hat der Code aus dem zitierten Text berechnet */
export interface MailProposal {
  id: string;
  mailId: string;
  kind: "frist" | "termin" | "todo";
  title: string;
  date: string | null;
  time: string | null;
  /** Textstelle, aus der das Datum stammt (leer, wenn keins sicher erkannt wurde) */
  quote: string;
  label: string;
  status: "offen" | "ja" | "nein";
  result: { logId: string | null; todoId?: string; eventId?: string } | null;
}

export interface MailDetail extends MailItem {
  proposals: MailProposal[];
  to: string;
  text: string;
  attachments: string[];
  truncated: boolean;
}

/** Meldung der tagesschau (fremder Text) */
export interface NewsItem {
  id: string;
  title: string;
  teaser: string;
  topline: string | null;
  date: string;
  url: string;
  ressort: string;
  breaking: boolean;
  /** Pfad des zwischengespeicherten Bildes; null ohne Bild */
  image: string | null;
  saved: boolean;
}

export const NEWS_RUBRICS = [
  "wichtig",
  "inland",
  "ausland",
  "wirtschaft",
  "wissen",
  "regional",
  "gemerkt",
] as const;
export type NewsRubric = (typeof NEWS_RUBRICS)[number];

export const NEWS_TOPICS = ["inland", "ausland", "wirtschaft", "wissen", "regional"] as const;
export const NewsSettingsSchema = z.object({
  topics: z.array(z.enum(NEWS_TOPICS)).max(5),
  region: z.number().int().min(1).max(16).nullable(),
  homeCount: z.number().int().min(0).max(5),
});
export type NewsSettings = z.infer<typeof NewsSettingsSchema>;

/** Eintrag der Tages-Zeitleiste auf Home */
export interface HomeTimelineItem {
  id: string;
  kind: "termin" | "essen";
  /** Anzeige: „14:30“, „ganztägig“ oder „Abend“ */
  label: string;
  /** Sortierung (HH:MM; ganztägig „00:00“) */
  sort: string;
  title: string;
  sub: string | null;
  href: string | null;
  /** nur Essen */
  cooked?: boolean;
}

/** „Aktuell“ auf Home (höchstens vier): was jetzt Aufmerksamkeit braucht */
export type HomeNow =
  | {
      kind: "vorschlag";
      proposal: MailProposal & { from: string; subject: string };
    }
  | { kind: "frist"; id: string; title: string; text: string; href: string }
  | { kind: "mail"; id: string; title: string; text: string; href: string };

export interface HomeData {
  date: string;
  today: string;
  timeline: HomeTimelineItem[];
  tiles: {
    buero: { unread: number; deadlines: number };
    essen: { open: number };
    listen: { open: number };
  };
  aktuell: HomeNow[];
  news: NewsItem[];
}

/** „Heute im Postfach“ je Postfach: bei „Lesen & Entwürfe“ von Mistral geschrieben (fremder Text), sonst im Code */
export interface MailDigest {
  accountId: string;
  name: string;
  color: string;
  /** Mails der letzten 24 Stunden */
  count: number;
  important: number;
  /** null: noch nicht geschrieben */
  text: string | null;
  by: "modell" | "code";
}

/** Gruppe beim Aufräumen (nur Archivieren, nie Löschen) */
export interface MailCleanupGroup {
  key: string;
  label: string;
  hint: string;
  count: number;
  /** Mehr als gezählt (es wird höchstens bis zur Grenze gezählt) */
  capped: boolean;
  checked: boolean;
}

export interface MailCleanupPreview {
  accountId: string;
  /** Recht zum Archivieren fehlt: Google neu verbinden */
  canArchive: boolean;
  token: string | null;
  groups: MailCleanupGroup[];
  /** Abmelde-Links aus den Mails (nur https, öffnet Tom selbst) */
  unsubscribe: { sender: string; url: string; count: number }[];
}

export const MailCleanupSchema = z.object({
  token: z.string().min(1),
  groups: z.array(z.string()).min(1),
});

export const DocumentSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: DocumentCategorySchema,
  area: DocumentAreaSchema,
  /** Erscheint im Sammelordner „Steuer“ */
  taxRelevant: z.boolean(),
  /** Privat: Frieda liest den Inhalt nie (auch nicht auf Bitte) */
  private: z.boolean(),
  pageCount: z.number().int(),
  sizeBytes: z.number().int(),
  readStatus: z.enum(DOCUMENT_READ_STATUS),
  /** Fehler beim Lesen oder beim Vorschlag (verständlich) */
  readError: z.string().nullable(),
  /** Vorschlag des lokalen Modells; null, solange nichts vorliegt */
  suggestion: DocumentSuggestionSchema.nullable(),
  createdAt: z.string(),
});
export type Document = z.infer<typeof DocumentSchema>;

export const DocumentPatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  category: DocumentCategorySchema.optional(),
  area: DocumentAreaSchema.optional(),
  taxRelevant: z.boolean().optional(),
  private: z.boolean().optional(),
  /** Vorschlag des Modells erledigt (übernommen oder verworfen) */
  dismissSuggestion: z.literal(true).optional(),
});
export type DocumentPatch = z.infer<typeof DocumentPatchSchema>;

// ---------- Wissen ----------

export const KnowledgeNoteSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  topic: z.string(),
  bodyMd: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  trashedAt: z.string().nullable(),
});
export type KnowledgeNote = z.infer<typeof KnowledgeNoteSchema>;

export const KnowledgeHitSchema = z.object({
  slug: z.string(),
  title: z.string(),
  topic: z.string(),
  snippet: z.string(),
  score: z.number(),
});
export type KnowledgeHit = z.infer<typeof KnowledgeHitSchema>;

// ---------- Aktivität (was hat die KI getan) ----------

export const ActivityEntrySchema = z.object({
  id: z.string(),
  tool: z.string(),
  category: z.string(),
  summary: z.string(),
  approval: z.string(),
  createdAt: z.string(),
  undoneAt: z.string().nullable(),
  undoable: z.boolean(),
});
export type ActivityEntry = z.infer<typeof ActivityEntrySchema>;

// ---------- Kalender (eigene Termine) ----------

export const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM");

export const EventSchema = z.object({
  id: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  location: z.string().nullable(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  allDay: z.boolean(),
  startTime: TimeSchema.nullable(),
  endTime: TimeSchema.nullable(),
  recurrence: RecurrenceSchema.nullable(),
  source: z.string(),
  /** Kalendername bei gelesenen Google-Terminen */
  externalCalendar: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CalendarEvent = z.infer<typeof EventSchema>;

export const EventCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(5000).nullish(),
  location: z.string().trim().max(200).nullish(),
  startDate: IsoDateSchema,
  /** Nur bei ganztägigen Terminen über mehrere Tage (letzter Tag, inklusive) */
  endDate: IsoDateSchema.nullish(),
  allDay: z.boolean().optional(),
  startTime: TimeSchema.nullish(),
  endTime: TimeSchema.nullish(),
  recurrence: RecurrenceSchema.nullish(),
});
export type EventCreate = z.infer<typeof EventCreateSchema>;
export const EventPatchSchema = EventCreateSchema.partial();
export type EventPatch = z.infer<typeof EventPatchSchema>;

/** Ein Vorkommen eines Termins (bei Wiederholungen eines von vielen) */
export const EventOccurrenceSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  location: z.string().nullable(),
  /** Beginn dieses Vorkommens */
  date: IsoDateSchema,
  /** Letzter Tag dieses Vorkommens (inklusive) */
  endDate: IsoDateSchema,
  allDay: z.boolean(),
  startTime: TimeSchema.nullable(),
  endTime: TimeSchema.nullable(),
  recurring: z.boolean(),
  /** Wie oft sich der Termin wiederholt (für Anzeige „↻ WÖCHENTL.“) */
  freq: z.enum(["daily", "weekly", "monthly", "yearly"]).nullable(),
  source: z.string(),
  externalCalendar: z.string().nullable(),
});
export type EventOccurrence = z.infer<typeof EventOccurrenceSchema>;

// ---------- Heute ----------

export const TodaySchema = z.object({
  date: IsoDateSchema,
  overdue: z.array(TodoSchema),
  dueToday: z.array(TodoSchema),
  /** Fällig in den nächsten 7 Tagen (ohne heute) */
  upcoming: z.array(TodoSchema),
  /** Termine heute und in den nächsten 7 Tagen (ohne heute) */
  eventsToday: z.array(EventOccurrenceSchema),
  eventsUpcoming: z.array(EventOccurrenceSchema),
  shoppingOpen: z.number().int(),
  recentKnowledge: z.array(
    z.object({ slug: z.string(), title: z.string(), updatedAt: z.string() }),
  ),
});
export type Today = z.infer<typeof TodaySchema>;

// ---------- Verbrauch (Chat-Kosten) ----------

export const UsageBucketSchema = z.object({
  requests: z.number().int(),
  inputTokens: z.number().int(),
  outputTokens: z.number().int(),
  /** Summe der bekannten Kosten in US-Dollar (OpenRouter-Abrechnung) */
  costUsd: z.number(),
  /** Anfragen ohne Kostenangabe (in costUsd nicht enthalten) */
  costMissing: z.number().int(),
});
export const UsageSummarySchema = z.object({
  today: UsageBucketSchema,
  month: UsageBucketSchema,
  total: UsageBucketSchema,
});
export type UsageSummary = z.infer<typeof UsageSummarySchema>;

// ---------- Wissen-Graph ----------

export const KnowledgeGraphSchema = z.object({
  topics: z.array(z.object({ name: z.string(), count: z.number().int() })),
  notes: z.array(
    z.object({
      slug: z.string(),
      title: z.string(),
      topic: z.string(),
      updatedAt: z.string(),
      facts: z.array(z.string()),
    }),
  ),
  /** Verknüpfung, wenn der Titel der einen Notiz im Text der anderen vorkommt */
  edges: z.array(z.object({ from: z.string(), to: z.string() })),
});
export type KnowledgeGraph = z.infer<typeof KnowledgeGraphSchema>;

// ---------- Tagesbriefing und Wochenrückblick ----------

export interface BriefingData {
  date: string;
  stats: {
    dueToday: number;
    overdue: number;
    upcoming: number;
    shoppingOpen: number;
    events: number;
  };
  /** Termine heute (zeitlich sortiert) und die nächsten 7 Tage */
  events: EventOccurrence[];
  eventsUpcoming: EventOccurrence[];
  overdue: Todo[];
  dueToday: Todo[];
  upcoming: Todo[];
  /** Regelbasierte Hinweise („Auffällig“) */
  auffaellig: string[];
  /** Von der Assistentin geschriebener Absatz (gespeichert), sonst null */
  paragraph: string | null;
  /** Einfacher Text ohne Modell */
  fallback: string;
}

export interface ReviewData {
  week: string;
  weekNumber: number;
  start: string;
  end: string;
  previousWeek: string;
  nextWeek: string | null;
  erledigt: { total: number; perDay: number[]; vonFrieda: number; titel: string[] };
  gemerkt: { total: number; titel: string[] };
  einkaufAbgehakt: number;
  aktionenAssistentin: number;
  siege: string[];
  naechsteWoche: { title: string; dueDate: string }[];
  termineNaechsteWoche: EventOccurrence[];
  paragraph: string | null;
  fallback: string;
}

// ---------- OpenRouter-Konto (tatsächliche Kosten laut Anbieter) ----------

export interface OpenRouterAccountInfo {
  available: boolean;
  /** Warum nicht abrufbar (kein Schlüssel, Netzfehler, …) */
  error?: string;
  /** Dieser API-Schlüssel (Dollar) */
  key?: {
    usage: number;
    usageDaily: number;
    usageWeekly: number;
    usageMonthly: number;
    limit: number | null;
    limitRemaining: number | null;
    limitReset: string | null;
  };
  /** Ganzes Konto (Dollar); null, wenn nicht abrufbar */
  account: { totalCredits: number; totalUsage: number; remaining: number } | null;
  /** Guthaben unter der Warnschwelle */
  warn: boolean;
  warnBelowUsd: number;
}

// ---------- Einrichtung mit der Assistentin ----------

export const SETUP_STEP_IDS = [
  "ueber_mich",
  "openrouter",
  "google",
  "kalender",
  "gmail",
  "freigaben",
] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];

export interface SetupStep {
  id: SetupStepId;
  title: string;
  done: boolean;
  /** Wird aus dem tatsächlichen Zustand erkannt (nicht von Hand abgehakt) */
  detected: boolean;
  /** Seite der App, auf der der Schritt erledigt wird */
  page: string;
}

export interface SetupStatus {
  steps: SetupStep[];
  doneCount: number;
  total: number;
  /** Karte auf Heute nicht mehr zeigen (weggeklickt oder alles erledigt) */
  dismissed: boolean;
}

// ---------- Navigation (Ordner und Feats) ----------

export const FolderSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  icon: z.string(),
  parentId: z.string().nullable(),
  position: z.number().int(),
  /** Kladde: unten abgesetzt */
  pinnedBottom: z.boolean(),
});
export type Folder = z.infer<typeof FolderSchema>;

export const FeatSchema = z.object({
  id: z.string(),
  kind: z.enum(["builtin", "adaptive"]),
  key: z.string(),
  name: z.string(),
  icon: z.string(),
  folderId: z.string().nullable(),
  position: z.number().int(),
  archivedAt: z.string().nullable(),
  createdBy: z.enum(["user", "assistant"]),
  createdAt: z.string(),
  private: z.boolean(),
});
export type Feat = z.infer<typeof FeatSchema>;

export interface Navigation {
  folders: Folder[];
  feats: Feat[];
}

// ---------- Home aus Widgets ----------

export const WIDGET_TYPES = [
  "events_today",
  "events_week",
  "mini_month",
  "next_event",
  "todos_due",
  "todo_quick",
  "shopping_count",
  "shopping_open",
  "shopping_often",
  "quick_note",
  "notes_recent",
  "deadlines",
  "contracts_sum",
  "docs_recent",
  "docs_naming",
  "briefing",
  "review",
  "ask",
  "suggestion",
  "mails_new",
  "credit_warning",
  "setup",
  "shortcut",
  "metric",
  "feat_view",
] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];
export const WidgetSizeSchema = z.enum(["S", "M", "L"]);
export type WidgetSize = z.infer<typeof WidgetSizeSchema>;
/** Höchstzahl der Widgets auf dem Home (UMSETZUNG.md E8) */
export const MAX_WIDGETS = 40;

const ClockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const VisibilitySchema = z.object({
  mode: z.enum(["always", "whenDue", "timeOfDay", "weekdays"]),
  from: ClockSchema.optional(),
  to: ClockSchema.optional(),
  /** Wochentage, Montag = 0 … Sonntag = 6 */
  days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
});
export type Visibility = z.infer<typeof VisibilitySchema>;

export const WidgetConfigSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(WIDGET_TYPES),
  source: z.object({ featKey: z.string().max(64), viewId: z.string().max(64).optional() }),
  size: WidgetSizeSchema,
  title: z.string().max(60).optional(),
  filter: z.record(z.string(), z.unknown()).optional(),
  sort: z.string().max(64).optional(),
  limit: z.number().int().min(1).max(20).optional(),
  /** Zusätzliche Angaben (z. B. Shortcut: Ziel und Live-Wert) */
  config: z.record(z.string(), z.unknown()).optional(),
  visibility: VisibilitySchema,
  pinned: z.boolean(),
  positionPhone: z.number().int().min(0),
  positionDesktop: z.number().int().min(0),
});
export type WidgetConfig = z.infer<typeof WidgetConfigSchema>;

export const HomeLayoutSchema = z.object({
  widgets: z.array(WidgetConfigSchema),
  updatedAt: z.string().nullable(),
});
export type HomeLayout = z.infer<typeof HomeLayoutSchema>;

// ---------- Sammlungen (adaptive Feats, UMSETZUNG.md 5.4) ----------

/** Symbole (Raster 24, Linie 1,6); dieselbe Liste wie `ICON_PATHS` in apps/web/src/icons.tsx */
export const ICON_NAMES = [
  "home",
  "kalender",
  "liste",
  "haken",
  "papier",
  "ordner",
  "kladde",
  "eigenes",
  "stern",
  "herz",
  "pflanze",
  "tropfen",
  "zaehler",
  "blitz",
  "werkzeug",
  "auto",
  "person",
  "personen",
  "geschenk",
  "buch",
  "film",
  "musik",
  "essen",
  "korb",
  "muenze",
  "koffer",
  "reise",
  "puls",
  "mond",
  "sonne",
  "uhr",
  "glocke",
  "ort",
  "kamera",
  "stift",
  "idee",
  "ziel",
  "diagramm",
] as const;
/** Für Feats wählbar: alle außer Home und Eigenes */
export const FEAT_ICONS = ICON_NAMES.filter((n) => n !== "home" && n !== "eigenes");

/** Grenzen (5.4): 30 eigene Feats, 25 Felder, 10 000 Einträge, 50 je Seite, 12 Blöcke */
export const COLLECTION_LIMITS = {
  feats: 30,
  fields: 25,
  records: 10_000,
  pageSize: 50,
  blocks: 12,
  views: 12,
  options: 50,
  /** Entfernte Felder behalten ihre Werte so lange, archivierte Feats lassen sich so lange zurückholen */
  keepDays: 30,
} as const;

export const FIELD_TYPES = [
  "text",
  "longtext",
  "number",
  "money",
  "date",
  "datetime",
  "duration",
  "boolean",
  "select",
  "multiselect",
  "rating",
  "rhythm",
  "person",
  "ref",
  "link",
  "file",
] as const;
export const FieldTypeSchema = z.enum(FIELD_TYPES, {
  error: `Diesen Feldtyp gibt es nicht. Erlaubt: ${FIELD_TYPES.join(", ")}.`,
});
export type FieldType = z.infer<typeof FieldTypeSchema>;

export const VIEW_TYPES = [
  "list",
  "checklist",
  "table",
  "cards",
  "tracker",
  "due",
  "quickadd",
  "board",
  "calendar",
  "habit",
  "goal",
  "metric",
  "timeline",
  "countdown",
] as const;
export const ViewTypeSchema = z.enum(VIEW_TYPES, {
  error: `Diese Ansicht gibt es nicht. Erlaubt: ${VIEW_TYPES.join(", ")}.`,
});
export type ViewType = z.infer<typeof ViewTypeSchema>;

export const BLOCK_TYPES = [
  "stats",
  "tabs",
  "view",
  "form",
  "buttons",
  "chart",
  "links",
  "text",
] as const;

/** Ziele von Verweisen (`ref`); `person` verweist auf eine Wissensnotiz */
export const REF_KINDS = ["todo", "event", "note", "document", "contract", "record"] as const;
export type RefKind = (typeof REF_KINDS)[number];

/** Feld-IDs sind stabil: „f_“ + 8 Zeichen, ändern sich nie */
export const FieldIdSchema = z.string().regex(/^f_[a-z0-9]{8}$/, "Feld-ID: f_ und 8 Zeichen");
const PartIdSchema = z.string().regex(/^[a-z]_[a-z0-9]{8}$/, "ID: Buchstabe, _ und 8 Zeichen");
/** Für Sortierung und Filter zusätzlich zu Feld-IDs: Anlage- und Änderungszeit */
export const META_FIELDS = ["_created", "_updated"] as const;

export const FieldDefSchema = z.object({
  id: FieldIdSchema,
  name: z.string().trim().min(1).max(60),
  type: FieldTypeSchema,
  required: z.boolean().default(false),
  /** Standardwert; bei Datum auch „heute“, bei Zeitpunkt „jetzt“ */
  default: z.unknown().optional(),
  options: z.array(z.string().trim().min(1).max(60)).max(COLLECTION_LIMITS.options).optional(),
  unit: z.string().trim().max(16).optional(),
  formula: z.string().max(500).optional(),
  hidden: z.boolean().default(false),
  /** Entfernt (destruktive Änderung): Werte bleiben bis 30 Tage danach gespeichert */
  removedAt: z.string().optional(),
});
export type FieldDef = z.infer<typeof FieldDefSchema>;

export const ViewFilterSchema = z.object({
  fieldId: z.string().max(16),
  op: z.enum(["eq", "neq", "contains", "empty", "notEmpty", "lt", "lte", "gt", "gte"]),
  /** Bei Datumsfeldern auch „heute“ */
  value: z.unknown().optional(),
});
export type ViewFilter = z.infer<typeof ViewFilterSchema>;
export const ViewSortSchema = z.object({
  fieldId: z.string().max(16),
  dir: z.enum(["asc", "desc"]).default("asc"),
});
export type ViewSort = z.infer<typeof ViewSortSchema>;

export const ViewDefSchema = z.object({
  id: PartIdSchema,
  type: ViewTypeSchema,
  name: z.string().trim().min(1).max(40),
  filter: z.array(ViewFilterSchema).max(10).optional(),
  sort: z.array(ViewSortSchema).max(3).optional(),
  groupBy: z.string().max(16).optional(),
  visibleFieldIds: z.array(z.string().max(16)).max(COLLECTION_LIMITS.fields),
  config: z.record(z.string(), z.unknown()).default({}),
});
export type ViewDef = z.infer<typeof ViewDefSchema>;

export const PageBlockSchema = z.object({
  id: PartIdSchema,
  type: z.enum(BLOCK_TYPES, {
    error: `Diesen Block gibt es nicht. Erlaubt: ${BLOCK_TYPES.join(", ")}.`,
  }),
  config: z.record(z.string(), z.unknown()).default({}),
});
export type PageBlock = z.infer<typeof PageBlockSchema>;

export const CollectionDefSchema = z.object({
  id: z.string(),
  featId: z.string(),
  titleFieldId: FieldIdSchema,
  fields: z.array(FieldDefSchema),
  views: z.array(ViewDefSchema),
  page: z.array(PageBlockSchema),
  version: z.number().int().min(1),
});
export type CollectionDef = z.infer<typeof CollectionDefSchema>;

/**
 * Definition als Eingabe (Anlegen, Ändern): ohne id/featId/version; Feld-, Ansichts- und Block-IDs dürfen fehlen
 * (der Server vergibt sie). Ansichten und `titleFieldId` dürfen Felder auch über den Namen nennen.
 */
export const CollectionDefInputSchema = z.object({
  titleFieldId: z.string().max(60).optional(),
  fields: z.array(FieldDefSchema.extend({ id: FieldIdSchema.optional() })).max(100),
  views: z.array(ViewDefSchema.extend({ id: PartIdSchema.optional() })).default([]),
  page: z.array(PageBlockSchema.extend({ id: PartIdSchema.optional() })).default([]),
});
export type CollectionDefInput = z.input<typeof CollectionDefInputSchema>;

export const CollectionRecordSchema = z.object({
  id: z.string(),
  collectionId: z.string(),
  /** Schlüssel = Feld-ID */
  values: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  /** Felder, deren gespeicherter Wert nach einer Änderung der Definition nicht mehr passt (bleibt gespeichert) */
  invalidFieldIds: z.array(z.string()).optional(),
  /** Fehler berechneter Felder (Feld-ID → Text); das Feld hat dann keinen Wert */
  formulaErrors: z.record(z.string(), z.string()).optional(),
});
export type CollectionRecord = z.infer<typeof CollectionRecordSchema>;

export const FeatInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  icon: z.enum(FEAT_ICONS as unknown as [string, ...string[]], {
    error: `Dieses Symbol gibt es nicht. Erlaubt: ${FEAT_ICONS.join(", ")}.`,
  }),
  folderKey: z.string().min(1).max(40),
  private: z.boolean().optional(),
  definition: CollectionDefInputSchema,
});
export type FeatInput = z.input<typeof FeatInputSchema>;

export const FeatPatchSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  icon: z.enum(FEAT_ICONS as unknown as [string, ...string[]]).optional(),
  folderKey: z.string().min(1).max(40).optional(),
  private: z.boolean().optional(),
});
export type FeatPatch = z.infer<typeof FeatPatchSchema>;

/** Art einer Definitionsänderung: harmlos (nur Namen) bis destruktiv (Feld entfernt) */
export const CHANGE_CLASSES = ["rename", "additive", "restrictive", "destructive"] as const;
export type ChangeClass = (typeof CHANGE_CLASSES)[number];

export interface DefinitionChange {
  class: ChangeClass;
  /** Einträge, deren Wert danach nicht mehr passt (restriktiv) oder deren Wert ausgeblendet wird (destruktiv) */
  affected: number;
  definition: CollectionDef;
}

export interface RecordPage {
  records: CollectionRecord[];
  nextCursor: string | null;
}

// ---------- Wenn-Dann-Regeln in Feats (UMSETZUNG.md 5.8b) ----------

/** Grenzen: 20 Regeln je Feat, Tagesgrenze je Regel standardmäßig 10, höchstens 50 */
export const RULE_LIMITS = { perFeat: 20, dailyDefault: 10, dailyMax: 50 } as const;

const RuleFieldSchema = z.string().min(1).max(60);
const RuleClockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM");

export const RuleTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("record_created") }),
  z.object({ type: z.literal("record_changed"), fieldId: RuleFieldSchema.optional() }),
  z.object({
    type: z.literal("field_reaches"),
    fieldId: RuleFieldSchema,
    op: z.enum(["eq", "neq", "lt", "lte", "gt", "gte"]),
    value: z.union([z.string().max(200), z.number(), z.boolean()]),
  }),
  z.object({ type: z.literal("due"), fieldId: RuleFieldSchema, at: RuleClockSchema }),
  z.object({
    type: z.literal("schedule"),
    every: z.enum(["day", "week", "month"]),
    at: RuleClockSchema,
    /** Montag = 0 … Sonntag = 6 */
    weekday: z.number().int().min(0).max(6).optional(),
    day: z.number().int().min(1).max(28).optional(),
  }),
  z.object({ type: z.literal("button"), buttonId: z.string().min(1).max(60) }),
]);
export type RuleTrigger = z.infer<typeof RuleTriggerSchema>;

export const RuleActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set_field"),
    fieldId: RuleFieldSchema,
    value: z.union([z.string().max(500), z.number(), z.boolean(), z.null()]).optional(),
    formula: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal("create_record"),
    featKey: z.string().min(1).max(64),
    values: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("create_todo"),
    title: z.string().min(1).max(300),
    /** JJJJ-MM-TT oder „heute“ */
    due: z.string().max(10).optional(),
  }),
  z.object({ type: z.literal("check_todo"), ref: z.string().min(1).max(64) }),
  z.object({
    type: z.literal("create_event"),
    title: z.string().min(1).max(200),
    date: z.string().min(1).max(10),
    allDay: z.boolean().default(true),
  }),
  z.object({
    type: z.literal("append_note"),
    slug: z.string().min(1).max(120),
    text: z.string().min(1).max(1000),
  }),
  z.object({ type: z.literal("notify"), text: z.string().min(1).max(200) }),
  z.object({ type: z.literal("ask_assistant"), prompt: z.string().min(1).max(500) }),
  /** Legt im Gespräch eine Einkaufskarte aus Wochenplan und Kochbuch bereit (Tom bestätigt dort) */
  z.object({
    type: z.literal("suggest_shopping"),
    days: z.number().int().min(1).max(14).optional(),
  }),
]);
export type RuleAction = z.infer<typeof RuleActionSchema>;

export const RuleDefSchema = z.object({
  trigger: RuleTriggerSchema,
  /** Formel; die Regel läuft nur, wenn sie wahr ist */
  conditions: z.string().max(500).optional(),
  actions: z
    .array(RuleActionSchema)
    .min(1, "Mindestens eine Aktion")
    .max(3, "Höchstens 3 Aktionen"),
});
export type RuleDef = z.infer<typeof RuleDefSchema>;

export interface FeatRule {
  id: string;
  featKey: string;
  name: string;
  definition: RuleDef;
  paused: boolean;
  dailyLimit: number;
  createdBy: "user" | "assistant";
  createdAt: string;
  lastRunAt: string | null;
  runsToday: number;
  lastError: string | null;
  /** Auslöser und Aktionen in Worten (für Karte und Liste) */
  when: string;
  then: string[];
}
