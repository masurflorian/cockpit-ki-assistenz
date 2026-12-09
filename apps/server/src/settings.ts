import { NewsSettingsSchema } from "@cockpit/shared";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db/index.js";
import { settings } from "./db/schema.js";
import { nowIso } from "./lib/time.js";

/** Freigabe-Stufe für einstellbare Kategorien; „gesperrt“ = nie (die Aktion wird abgelehnt). */
export const ApprovalLevel = z.enum(["bestaetigen", "automatisch", "gesperrt"]);
export type ApprovalLevel = z.infer<typeof ApprovalLevel>;

/** Sprachnachrichten: gleich senden (ohne Prüfschritt) und unsicher erkannte Wörter an die Assistentin geben */
const VoiceSettings = z.object({
  sendDirect: z.boolean().default(false),
  markUncertain: z.boolean().default(true),
});

const AssistantSettings = z.object({
  name: z.string().trim().min(1).max(40),
  tone: z.string().trim().max(500),
  voice: VoiceSettings.default({ sendDirect: false, markUncertain: true }),
});

const ApprovalSettings = z.object({
  destruktiv: ApprovalLevel,
  aussenwirkung: ApprovalLevel,
  /** Änderungen am Aufbau eigener Feats (Felder, Ansichten); vor Etappe 6 gespeicherte Werte kennen das Feld nicht */
  struktur: ApprovalLevel.default("bestaetigen"),
  /** Abweichende Stufe für einzelne Tools (nur für einstellbare Kategorien wirksam). */
  tools: z.record(z.string(), ApprovalLevel),
});

/** Abgleich mit Google (vom Server gepflegt, nicht vom Nutzer einstellbar) */
const GoogleSettings = z.object({
  calendarId: z.string().nullable(),
  lastSyncAt: z.string().nullable(),
  lastError: z.string().nullable(),
  /** Aus welchen anderen Google-Kalendern Termine übernommen werden (Kalender-ID → an/aus). Fehlt ein Eintrag: nur der Hauptkalender. */
  readCalendars: z.record(z.string(), z.boolean()).default({}),
});

/** Stand der Einrichtung mit der Assistentin: von Hand abgeschlossene Schritte, Karte ausgeblendet */
const SetupSettings = z.object({
  done: z.array(z.string()),
  dismissed: z.boolean(),
});

/** Eigene Regeln von Tom (im Chat gesagt oder in den Einstellungen eingetragen) */
export const MAX_RULES = 30;
export const MAX_RULE_LENGTH = 300;
const RulesSettings = z.object({
  items: z.array(
    z.object({ id: z.string(), text: z.string().max(MAX_RULE_LENGTH), createdAt: z.string() }),
  ),
});

/** Dokumente: Kategorien, deren Inhalt Frieda nie liest (zusätzlich zum Schalter je Dokument) */
const NamingRuleSetting = z.object({
  date: z.enum(["tag", "monat", "aus"]),
  sender: z.boolean(),
  person: z.boolean(),
});
const DocumentSettings = z.object({
  privateCategories: z.array(z.string()),
  /** Abweichungen vom Standard-Namensschema je Art (Art → Bausteine) */
  naming: z.record(z.string(), NamingRuleSetting).default({}),
  /** Erkannter Absender (wie im Dokument) → Name im Dokumentnamen, z. B. „Jörg Beispiel“ → „fotostudio24“ */
  senderAliases: z.record(z.string(), z.string()).default({}),
  /** Mein Name („Vorname Nachname“): bei persönlichen Dokumenten die Person; vertauscht das Modell Absender und Person, wird zurückgetauscht */
  ownName: z.string().max(60).default(""),
});

/** VAPID-Schlüssel für Web Push (der private Teil ist verschlüsselt); null = noch nicht erzeugt */
const PushKeys = z.object({ publicKey: z.string(), privateKeyEnc: z.string() }).nullable();

/** Uhrzeit "HH:MM" (24 Stunden) */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM");
export const REMINDER_MINUTES = [15, 30, 60] as const;
export const DEADLINE_DAYS = [30, 14, 7, 3, 2, 1] as const;

/** Welche Benachrichtigungen kommen und wann (Zeiten in der Zeitzone des Servers, Europe/Berlin) */
const NotificationSettings = z.object({
  /** Tagesüberblick */
  overview: z.object({ on: z.boolean(), time: ClockTime }),
  /** Erinnerung vor Terminen mit Uhrzeit */
  events: z.object({
    on: z.boolean(),
    minutesBefore: z.literal(REMINDER_MINUTES),
  }),
  /** Vertragsfristen: so viele Tage vor dem letzten Kündigungstag, zur Uhrzeit `time` */
  deadlines: z.object({
    on: z.boolean(),
    daysBefore: z
      .array(z.literal(DEADLINE_DAYS))
      .min(1, "Mindestens eine Stufe")
      .max(DEADLINE_DAYS.length),
    time: ClockTime,
  }),
  /** Ruhezeit (darf über Mitternacht gehen): Meldungen warten bis `to` */
  quiet: z.object({ on: z.boolean(), from: ClockTime, to: ClockTime }),
  /** Neutrale Texte ohne Namen, Zahlen und Orte */
  hideContent: z.boolean(),
  /** Meldungen aus Wenn-Dann-Regeln in Feats („Fälliges aus Feats“); standardmäßig aus */
  featsDue: z.boolean().default(false),
  /** Push bei neuen wichtigen Mails (Einstufung durch Mistral oder Absender-Liste); standardmäßig an */
  mails: z.boolean().default(true),
  /** Erinnerungen auf Zuruf */
  reminders: z.object({ on: z.boolean() }).default({ on: true }),
  /** Abends nachfragen, ob das geplante Essen gekocht wurde (Nachricht im Chat plus Push) */
  mealAsk: z.object({ on: z.boolean(), time: ClockTime }).default({ on: true, time: "21:30" }),
});
export type NotificationSettings = z.infer<typeof NotificationSettings>;

/** Absender für Briefe (Kündigungsschreiben), nur hier auf dem Server gespeichert */
export const LETTER_ADDRESS_LINES = 4;
export const LETTER_LINE_LENGTH = 80;
const LetterSettings = z.object({
  senderName: z.string().trim().max(LETTER_LINE_LENGTH),
  senderAddress: z
    .string()
    .max(LETTER_ADDRESS_LINES * (LETTER_LINE_LENGTH + 2))
    .refine((v) => {
      const rows = v.split(/\r?\n/);
      return (
        rows.length <= LETTER_ADDRESS_LINES && rows.every((r) => r.length <= LETTER_LINE_LENGTH)
      );
    }, `Anschrift: höchstens ${LETTER_ADDRESS_LINES} Zeilen mit je ${LETTER_LINE_LENGTH} Zeichen`),
});

/** Wie weit die Assistentin das Home umordnen darf, und ob Nutzungssignale gemerkt werden */
const HomeSettings = z.object({
  reorder: z.enum(["off", "suggest", "auto"]).default("suggest"),
  usageSignals: z.boolean().default(true),
  /** Abschnitt (morgen, mittag, abend) → Datum der letzten automatischen Ordnung */
  lastAuto: z.record(z.string(), z.string().nullable()).default({}),
  /** Meldung über eine automatische Ordnung, die beim nächsten Chat gezeigt wird */
  pendingAutoNote: z.object({ text: z.string(), logId: z.string() }).nullable().default(null),
});

/** Brave-Suchanfragen im laufenden Monat (Monat als JJJJ-MM), für die harte Monatsgrenze */
const BraveUsageSettings = z.object({ month: z.string(), count: z.number().int().min(0) });

/** Zutaten, die Tom beim Einkauf aus Rezepten zuletzt abgewählt hat („haben wir da“); Namen kleingeschrieben */
export const MAX_PANTRY = 300;
const PantrySettings = z.object({ names: z.array(z.string().max(120)).max(MAX_PANTRY) });

const NewsSettings = NewsSettingsSchema;

/** Schlüssel für den Eingang „Teilen“ (Kurzbefehl): nur der SHA-256-Wert wird gespeichert */
const ShareSettings = z.object({
  tokenHash: z.string().nullable(),
  createdAt: z.string().nullable(),
});

const schemas = {
  share: ShareSettings,
  news: NewsSettings,
  home: HomeSettings,
  letter: LetterSettings,
  notifications: NotificationSettings,
  push: PushKeys,
  documents: DocumentSettings,
  rules: RulesSettings,
  braveUsage: BraveUsageSettings,
  pantry: PantrySettings,
  assistant: AssistantSettings,
  setup: SetupSettings,
  approvals: ApprovalSettings,
  google: GoogleSettings,
} as const;

type Schemas = typeof schemas;
export type SettingKey = keyof Schemas;
export type SettingValue<K extends SettingKey> = z.infer<Schemas[K]>;

export const DEFAULTS: { [K in SettingKey]: SettingValue<K> } = {
  share: { tokenHash: null, createdAt: null },
  news: { topics: ["inland", "ausland", "wirtschaft", "wissen"], region: null, homeCount: 4 },
  home: { reorder: "suggest", usageSignals: true, lastAuto: {}, pendingAutoNote: null },
  assistant: {
    name: "Frieda",
    tone: "Trocken-humorvoll, knapp, duzt. Freundlich, nie bürokratisch.",
    voice: { sendDirect: false, markUncertain: true },
  },
  approvals: {
    destruktiv: "bestaetigen",
    aussenwirkung: "bestaetigen",
    struktur: "bestaetigen",
    tools: {},
  },
  google: { calendarId: null, lastSyncAt: null, lastError: null, readCalendars: {} },
  setup: { done: [], dismissed: false },
  rules: { items: [] },
  braveUsage: { month: "", count: 0 },
  pantry: { names: [] },
  push: null,
  letter: { senderName: "", senderAddress: "" },
  notifications: {
    overview: { on: true, time: "07:30" },
    events: { on: true, minutesBefore: 30 },
    deadlines: { on: true, daysBefore: [14, 2], time: "09:00" },
    quiet: { on: true, from: "22:00", to: "07:00" },
    hideContent: false,
    featsDue: false,
    mails: true,
    reminders: { on: true },
    mealAsk: { on: true, time: "21:30" },
  },
  documents: {
    privateCategories: ["gesundheit", "bank"],
    naming: {},
    senderAliases: {},
    ownName: "",
  },
};

/**
 * Liest eine Einstellung. Ungültige oder fehlende Werte fallen auf den sicheren Standard zurück
 * (fail-closed: bei Freigaben ist das „bestaetigen“).
 */
export function getSetting<K extends SettingKey>(db: Db, key: K): SettingValue<K> {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return DEFAULTS[key];
  try {
    const parsed = schemas[key].safeParse(JSON.parse(row.valueJson));
    return parsed.success ? (parsed.data as SettingValue<K>) : DEFAULTS[key];
  } catch {
    return DEFAULTS[key];
  }
}

export function setSetting<K extends SettingKey>(
  db: Db,
  key: K,
  value: SettingValue<K>,
): SettingValue<K> {
  const parsed = schemas[key].parse(value) as SettingValue<K>;
  const valueJson = JSON.stringify(parsed);
  db.insert(settings)
    .values({ key, valueJson, updatedAt: nowIso() })
    .onConflictDoUpdate({ target: settings.key, set: { valueJson, updatedAt: nowIso() } })
    .run();
  return parsed;
}

export const settingSchemas = schemas;
