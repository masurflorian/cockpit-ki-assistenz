import type {
  ActivityEntry,
  CalendarEvent,
  Contract,
  ContractInput,
  ContractPatch,
  Document,
  DocumentPatch,
  EventCreate,
  EventOccurrence,
  EventPatch,
  Health,
  HomeData,
  KnowledgeGraph,
  KnowledgeHit,
  KnowledgeNote,
  MailAccess,
  MailAccount,
  MailCleanupPreview,
  MailDetail,
  MailDigest,
  MailItem,
  MailProposal,
  MailSenderRule,
  NewsItem,
  NewsRubric,
  NewsSettings,
  OpenRouterAccountInfo,
  ShoppingItem,
  Today,
  Todo,
  TodoCreate,
  TodoPatch,
  UsageSummary,
} from "@cockpit/shared";
import { useCallback, useEffect, useRef, useState } from "react";

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  redirectUri: string;
  calendar: { calendarId: string | null; lastSyncAt: string | null; lastError: string | null };
}

export interface NewMail {
  id: string;
  von: string;
  betreff: string;
  datum: string;
  vorschau: string;
}

export interface ArchivedSession {
  id: string;
  createdAt: string;
  archivedAt: string;
  preview: string;
  messages: number;
}

/** Notizvorschlag aus einem Import */
export interface ImportProposal {
  id: string;
  topic: string;
  title: string;
  body: string;
  private: boolean;
}

/** Vorschlag der Assistentin (Karte im Chat); Inhalt je nach Art */
export interface Proposal {
  id: string;
  kind: string;
  status: "open" | "accepted" | "declined";
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  expired: boolean;
}

/** Treffer der Suche, je Gruppe höchstens 8 */
export interface SearchResult {
  groups: {
    key: string;
    label: string;
    hits: { id: string; title: string; where: string; path: string }[];
  }[];
}

/** Kochbuch (Server: modules/cookbook.ts) */
export interface Recipe {
  id: string;
  name: string;
  kind: string | null;
  servings: number | null;
  totalMinutes: number | null;
  ingredients: string;
  steps: string;
  sourceUrl: string | null;
  rating: number | null;
  notes: string;
  lastCookedOn: string | null;
  cookedCount: number;
}

export interface Meal {
  id: string;
  date: string;
  dish: string;
  recipeId: string | null;
  servings: number | null;
  cooked: boolean;
  feedback: string | null;
}

/** Auswahlliste „auf die Einkaufsliste“ (Server: ShoppingPickPayload), bestätigt über den Vorschlag */
export interface ShoppingPick {
  proposalId: string;
  recipeName: string;
  items: {
    name: string;
    quantity: string | null;
    original: string;
    selected: boolean;
    onList: string | null;
  }[];
  hinweise: string[];
  ohneRezept?: string[];
}

/** Freigabe-Stufen (Server: settings.ts); „gesperrt“ = Nie */
export type ApprovalLevel = "bestaetigen" | "automatisch" | "gesperrt";
export interface Approvals {
  destruktiv: ApprovalLevel;
  aussenwirkung: ApprovalLevel;
  struktur: ApprovalLevel;
  tools: Record<string, ApprovalLevel>;
}

/** Kündigungsschreiben (Aufbau wie apps/server/src/modules/letters.ts) */
export type LetterPart =
  | { kind: "text"; text: string }
  | { kind: "gap"; label: string }
  | { kind: "em"; text: string };
export type LetterBlock =
  | {
      kind: "line";
      role: "sender" | "recipient" | "date" | "subject" | "body" | "signature";
      parts: LetterPart[];
    }
  | { kind: "paragraph"; parts: LetterPart[] }
  | { kind: "space" };
export interface LetterModel {
  blocks: LetterBlock[];
  gaps: string[];
}
export interface LetterFields {
  senderName?: string;
  senderAddress?: string;
  recipientAddress?: string;
  place?: string;
  date?: string;
  contractNumber?: string;
}

/** Welche Benachrichtigungen kommen und wann (Zeiten als HH:MM, Europe/Berlin) */
export interface NotificationSettings {
  overview: { on: boolean; time: string };
  events: { on: boolean; minutesBefore: 15 | 30 | 60 };
  deadlines: { on: boolean; daysBefore: number[]; time: string };
  quiet: { on: boolean; from: string; to: string };
  hideContent: boolean;
  /** Meldungen aus Regeln in Feats (Standard aus) */
  featsDue?: boolean;
  /** Push bei wichtigen neuen Mails */
  mails?: boolean;
  reminders?: { on: boolean };
  mealAsk?: { on: boolean; time: string };
}

/** Zustand des Servers (nur lesen) */
export interface SystemInfo {
  reachableMs: number;
  backupAt: string | null;
  restartedAt: string;
  /** Vorschau auf einer Datenkopie */
  preview?: boolean;
  google: boolean;
  diskUsed: number | null;
  diskTotal: number | null;
  version: string;
  /** Websuche (Brave) eingerichtet */
  websearch?: boolean;
  websearchUsage?: { used: number; limit: number } | null;
}

export interface ReadCalendar {
  id: string;
  name: string;
  enabled: boolean;
  primary: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Weitere Angaben des Servers (z. B. `code`, `field`, `issues` bei 422) */
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });
  if (!res.ok) {
    const body = await res
      .json()
      .then((j: Record<string, unknown>) => j)
      .catch(() => ({}) as Record<string, unknown>);
    const msg = typeof body.error === "string" ? body.error : undefined;
    throw new ApiError(res.status, msg ?? `Fehler ${res.status}`, body);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

/** Das Dokument gibt es schon (gleiche Datei noch einmal hochgeladen). */
export class DuplicateError extends ApiError {
  constructor(
    message: string,
    readonly duplicateOf: { id: string; name: string; createdAt: string },
  ) {
    super(409, message);
  }
}

/** Dateien hochladen (multipart): der Browser setzt den Inhaltstyp samt Grenze selbst. */
async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: "POST", body: form });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      duplicateOf?: DuplicateError["duplicateOf"];
    };
    const msg = body.error ?? `Fehler ${res.status}`;
    if (res.status === 409 && body.duplicateOf) throw new DuplicateError(msg, body.duplicateOf);
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

/** Eine Datei (oder Fotoserie), die es schon gibt: was hochgeladen werden sollte und was schon da ist. */
export interface Duplicate {
  files: File[];
  of: DuplicateError["duplicateOf"];
}

/**
 * Dateien ablegen: mehrere Fotos ergeben EIN Dokument (die Seiten), jedes PDF ein eigenes.
 * Gibt die angelegten Dokumente zurück (Fotos zuerst, dann PDFs in Reihenfolge) und die Dubletten, die nicht
 * abgelegt wurden (nichts wird still verworfen: die Oberfläche fragt nach).
 */
export async function uploadDocuments(
  files: File[],
): Promise<{ created: Document[]; duplicates: Duplicate[] }> {
  const pdfs = files.filter((f) => f.type === "application/pdf");
  const images = files.filter((f) => f.type !== "application/pdf");
  const batches = [...(images.length > 0 ? [images] : []), ...pdfs.map((p) => [p])];
  const created: Document[] = [];
  const duplicates: Duplicate[] = [];
  for (const batch of batches) {
    try {
      created.push(await api.dokumentHochladen(batch));
    } catch (e) {
      if (!(e instanceof DuplicateError)) throw e;
      duplicates.push({ files: batch, of: e.duplicateOf });
    }
  }
  return { created, duplicates };
}

/** Eigene Liste mit Zählern (offen/erledigt) */
export interface ListOverview {
  id: string;
  name: string;
  position: number;
  open?: number;
  done?: number;
  createdAt: string;
  updatedAt: string;
}
export interface ListEntry {
  id: string;
  listId: string;
  text: string;
  doneAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}
export interface Note {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export const api = {
  health: () => call<Health>("/health"),
  heute: () => call<Today>("/heute"),
  home: (tag?: string) => call<HomeData>(`/home${tag ? `?tag=${tag}` : ""}`),
  rezepte: () => call<Recipe[]>("/rezepte"),
  rezept: (id: string) => call<Recipe>(`/rezepte/${id}`),
  rezeptGekocht: (id: string) => post<Recipe>(`/rezepte/${id}/gekocht`),
  rezeptEinkauf: (id: string, portionen?: number) =>
    post<ShoppingPick>(`/rezepte/${id}/einkauf`, portionen ? { portionen } : {}),
  wochenplan: () => call<{ von: string; bis: string; heute: string; meals: Meal[] }>("/wochenplan"),
  essenPlanen: (m: { date: string; dish: string; recipeId?: string | null }) =>
    post<Meal>("/wochenplan", m),
  essenAendern: (id: string, patch: { dish?: string; recipeId?: string | null }) =>
    call<Meal>(`/wochenplan/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  essenEntfernen: (id: string) => call<void>(`/wochenplan/${id}`, { method: "DELETE" }),
  essenGekocht: (id: string, gekocht: boolean) =>
    post<Meal>(`/wochenplan/${id}/gekocht`, { gekocht }),
  wocheEinkauf: () => post<ShoppingPick>("/wochenplan/einkauf", {}),
  zaehler: () => call<{ buero: number; essen: number; listen: number }>("/zaehler"),
  einstellungen: () =>
    call<{
      approvals: Approvals;
      assistant?: {
        name: string;
        tone: string;
        voice?: { sendDirect: boolean; markUncertain: boolean };
      };
    }>("/einstellungen"),
  suche: (q: string) => call<SearchResult>(`/suche${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  einstellungenSpeichern: (patch: {
    assistant?: { name: string; tone: string };
    approvals?: Approvals;
  }) =>
    call<{ approvals: Approvals }>("/einstellungen", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  todos: (done = false) => call<Todo[]>(`/todos${done ? "?erledigt=1" : ""}`),
  todoAnlegen: (t: TodoCreate) => post<Todo>("/todos", t),
  todoAendern: (id: string, patch: TodoPatch) =>
    call<Todo>(`/todos/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  todoErledigen: (id: string) => post<{ todo: Todo; next: Todo | null }>(`/todos/${id}/erledigen`),
  todoWiederOeffnen: (id: string) => post<Todo>(`/todos/${id}/wieder-oeffnen`),
  todoLoeschen: (id: string) => call<void>(`/todos/${id}`, { method: "DELETE" }),
  // Eigene Listen und Notizen
  listen: () => call<ListOverview[]>("/listen"),
  listeAnlegen: (name: string) => post<ListOverview>("/listen", { name }),
  liste: (id: string) => call<{ list: ListOverview; items: ListEntry[] }>(`/listen/${id}`),
  listeUmbenennen: (id: string, name: string) =>
    call<ListOverview>(`/listen/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  listeLoeschen: (id: string) => call<void>(`/listen/${id}`, { method: "DELETE" }),
  listeErledigteEntfernen: (id: string) =>
    post<{ removed: number }>(`/listen/${id}/erledigte-entfernen`),
  eintragAnlegen: (listId: string, text: string) =>
    post<ListEntry>(`/listen/${listId}/eintraege`, { text }),
  eintragAendern: (id: string, patch: { text?: string; erledigt?: boolean }) =>
    call<ListEntry>(`/listeneintraege/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  eintragLoeschen: (id: string) => call<void>(`/listeneintraege/${id}`, { method: "DELETE" }),
  notizen: () => call<Note[]>("/notizen"),
  notiz: (id: string) => call<Note>(`/notizen/${id}`),
  notizAnlegen: (title: string, body = "") => post<Note>("/notizen", { title, body }),
  notizAendern: (id: string, patch: { title?: string; body?: string }) =>
    call<Note>(`/notizen/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  notizLoeschen: (id: string) => call<void>(`/notizen/${id}`, { method: "DELETE" }),
  termine: (von: string, bis: string) => call<EventOccurrence[]>(`/termine?von=${von}&bis=${bis}`),
  termin: (id: string) => call<CalendarEvent>(`/termine/${id}`),
  terminAnlegen: (e: EventCreate) =>
    post<{ event: CalendarEvent; conflicts: EventOccurrence[] }>("/termine", e),
  terminAendern: (id: string, patch: EventPatch) =>
    call<{ event: CalendarEvent; conflicts: EventOccurrence[] }>(`/termine/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  terminLoeschen: (id: string) => call<void>(`/termine/${id}`, { method: "DELETE" }),
  einkauf: () => call<{ items: ShoppingItem[]; frequent: { name: string }[] }>("/einkauf"),
  einkaufHinzufuegen: (name: string) => post<unknown>("/einkauf", { items: [{ name }] }),
  einkaufAendern: (
    id: string,
    patch: { name?: string; quantity?: string | null; section?: string },
  ) => call<ShoppingItem>(`/einkauf/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  einkaufAbhaken: (id: string, checked: boolean) =>
    call<unknown>(`/einkauf/${id}`, { method: "PATCH", body: JSON.stringify({ checked }) }),
  einkaufLeeren: () => post<{ count: number }>("/einkauf/leeren"),
  wissen: () => call<KnowledgeNote[]>("/wissen"),
  wissenGraph: () => call<KnowledgeGraph>("/wissen/graph"),
  wissenNotiz: (slug: string) => call<KnowledgeNote>(`/wissen/${encodeURIComponent(slug)}`),
  wissenSuche: (q: string) => call<KnowledgeHit[]>(`/wissen/suche?q=${encodeURIComponent(q)}`),
  wissenAnlegen: (n: { title: string; topic: string; content: string }) =>
    post<KnowledgeNote>("/wissen", n),
  wissenSpeichern: (slug: string, content: string) =>
    call<KnowledgeNote>(`/wissen/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    }),
  wissenPapierkorbListe: () => call<KnowledgeNote[]>("/wissen/papierkorb"),
  wissenWiederherstellen: (slug: string) =>
    post<void>(`/wissen/${encodeURIComponent(slug)}/wiederherstellen`),
  wissenPapierkorb: (slug: string) => post<void>(`/wissen/${encodeURIComponent(slug)}/papierkorb`),
  // ---------- Eigene Feats (Sammlungen) ----------
  wissenImportHolen: (text: string) =>
    post<{ importId: string; proposals: ImportProposal[] }>("/wissen/import", { text }),
  wissenImportOffen: () =>
    call<{ imports: { importId: string; proposals: ImportProposal[] }[] }>("/wissen/import/offen"),
  wissenImportUebernehmen: (
    importId: string,
    ids: string[] | "all",
    edits?: Record<string, { title?: string; body?: string; topic?: string }>,
  ) =>
    post<{ accepted: { id: string; title: string; slug: string; logId: string | null }[] }>(
      `/wissen/import/${encodeURIComponent(importId)}/accept`,
      { ids, edits },
    ),
  wissenImportWegwerfen: (importId: string, ids: string[] | "all") =>
    post<{ discarded: number }>(`/wissen/import/${encodeURIComponent(importId)}/discard`, { ids }),
  /** Schalter für Sprachnachrichten speichern (Name und Tonfall bleiben) */
  sprachSchalterSpeichern: (
    assistant: { name: string; tone: string },
    voice: { sendDirect?: boolean; markUncertain?: boolean },
  ) =>
    call<unknown>("/einstellungen", {
      method: "PATCH",
      body: JSON.stringify({ assistant: { ...assistant, voice } }),
    }),
  // ---------- Vorschläge der Assistentin (Karten im Chat) ----------
  vorschlag: (id: string) => call<Proposal>(`/proposals/${encodeURIComponent(id)}`),
  vorschlaege: (kind: string, status: string) =>
    call<{ proposals: Proposal[] }>(`/proposals?kind=${kind}&status=${status}`),
  vorschlagAnnehmen: (id: string, body?: { selected: number[] }) =>
    post<{ status: "accepted"; result: Record<string, unknown>; repeated: boolean }>(
      `/proposals/${encodeURIComponent(id)}/accept`,
      body,
    ),
  vorschlagAblehnen: (id: string) =>
    post<{ status: "declined" }>(`/proposals/${encodeURIComponent(id)}/decline`),
  vorschlagAendern: (id: string, payload: Record<string, unknown>) =>
    call<Proposal>(`/proposals/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ payload }),
    }),
  aktivitaet: () => call<ActivityEntry[]>("/aktivitaet"),
  rueckgaengig: (id: string) => post<void>(`/aktivitaet/${id}/rueckgaengig`),
  wiederherstellen: (id: string) => post<void>(`/aktivitaet/${id}/wiederherstellen`),
  googleStatus: () => call<GoogleStatus>("/google/status"),
  googleVerbinden: () => post<{ url: string }>("/google/connect"),
  googleTrennen: () => post<void>("/google/disconnect"),
  googleKalender: () => call<ReadCalendar[]>("/google/kalender"),
  googleKalenderSetzen: (id: string, enabled: boolean) =>
    call<ReadCalendar[]>(`/google/kalender/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),
  googleAbgleichen: () =>
    post<{
      skipped?: string;
      created: number;
      updated: number;
      deleted: number;
      eventsRead: number;
    }>("/google/sync"),
  dokumente: (q = "", kategorie = "") =>
    call<Document[]>(
      `/dokumente?q=${encodeURIComponent(q)}${kategorie ? `&kategorie=${kategorie}` : ""}`,
    ),
  dokument: (id: string) => call<Document>(`/dokumente/${id}`),
  dokumentHochladen: (files: File[], keepDuplicate = false) => {
    const form = new FormData();
    for (const f of files) form.append("dateien", f);
    if (keepDuplicate) form.append("duplikat", "behalten");
    return upload<Document>("/dokumente", form);
  },
  dokumentAendern: (id: string, patch: DocumentPatch) =>
    call<Document>(`/dokumente/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  dokumentText: (id: string) => call<{ pages: string[] | null }>(`/dokumente/${id}/text`),
  /** Sprachnachricht lokal erkennen lassen (Audio wird nicht gespeichert). */
  sprache: (audio: Blob) => {
    const type = audio.type || "audio/webm";
    const ext =
      type.includes("mp4") || type.includes("aac") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    const form = new FormData();
    form.append("audio", new File([audio], `aufnahme.${ext}`, { type }));
    return upload<{ text: string; uncertain?: string[]; durationSec?: number }>("/sprache", form);
  },
  teilenStatus: () => call<{ configured: boolean; createdAt: string | null }>("/teilen/status"),
  teilenSchluessel: () => post<{ token: string }>("/teilen/schluessel"),
  teilenSchluesselLoeschen: () => call<void>("/teilen/schluessel", { method: "DELETE" }),
  teilenOffen: () => call<SharedItem[]>("/teilen/offen"),
  teilenGeoeffnet: (id: string) => post<SharedItem>(`/teilen/${id}/geoeffnet`),
  pushStatus: () =>
    call<{
      configured: boolean;
      publicKey: string | null;
      devices: {
        id: string;
        label: string;
        createdAt: string;
        lastSuccessAt: string | null;
        lastError: string | null;
      }[];
    }>("/push/status"),
  pushAnmelden: (
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    label: string,
  ) => post<{ id: string }>("/push/abo", { ...sub, label }),
  pushGeraetEntfernen: (id: string) => call<void>(`/push/geraete/${id}`, { method: "DELETE" }),
  pushTest: () => post<{ sent: number; removed: number; failed: number }>("/push/test"),
  regeln: () => call<{ id: string; text: string; createdAt: string }[]>("/regeln"),
  system: () => call<SystemInfo>("/system"),
  pushEinstellungen: () => call<NotificationSettings>("/push/einstellungen"),
  pushEinstellungenSpeichern: (value: NotificationSettings) =>
    call<NotificationSettings>("/push/einstellungen", {
      method: "PUT",
      body: JSON.stringify(value),
    }),
  dokumentNeuLesen: (id: string) => post<Document>(`/dokumente/${id}/neu-lesen`),
  benennung: () =>
    call<{
      types: {
        art: string;
        category: import("@cockpit/shared").DocumentCategory;
        rule: { date: "tag" | "monat" | "aus"; sender: boolean; person: boolean };
        default: { date: "tag" | "monat" | "aus"; sender: boolean; person: boolean };
      }[];
      privateCategories: string[];
      senderAliases: Record<string, string>;
      ownName: string;
    }>("/dokumente/benennung"),
  benennungSpeichern: (
    naming: Record<string, { date: "tag" | "monat" | "aus"; sender: boolean; person: boolean }>,
    privateCategories: string[],
    senderAliases: Record<string, string>,
    ownName?: string,
  ) =>
    call<unknown>("/dokumente/benennung", {
      method: "PUT",
      body: JSON.stringify({ naming, privateCategories, senderAliases, ownName }),
    }),
  dokumentLoeschen: (id: string) => call<void>(`/dokumente/${id}`, { method: "DELETE" }),
  postfaecher: () => call<MailAccount[]>("/postfaecher"),
  absender: () => call<MailSenderRule[]>("/absender"),
  mailVorschlaege: () =>
    call<(MailProposal & { from: string; subject: string })[]>("/mail-vorschlaege"),
  mailVorschlagJa: (id: string) => post<MailProposal>(`/mail-vorschlaege/${id}/ja`),
  mailVorschlagNein: (id: string) => post<MailProposal>(`/mail-vorschlaege/${id}/nein`),
  postfachAendern: (id: string, patch: { include?: boolean; access?: MailAccess }) =>
    call<MailAccount>(`/postfaecher/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  mails: (konto?: string) =>
    call<MailItem[]>(`/mails${konto ? `?konto=${encodeURIComponent(konto)}` : ""}`),
  mail: (id: string) => call<MailDetail>(`/mails/${encodeURIComponent(id)}`),
  nachrichten: (rubrik: NewsRubric) =>
    call<{
      items: NewsItem[];
      status: { lastOkAt: string | null; lastError: string | null; hasData: boolean };
    }>(`/nachrichten?rubrik=${rubrik}`),
  nachrichtenAktualisieren: () => post<unknown>("/nachrichten/aktualisieren"),
  nachrichtMerken: (id: string, on: boolean) =>
    call<NewsItem>(`/nachrichten/${encodeURIComponent(id)}/merken`, {
      method: on ? "PUT" : "DELETE",
    }),
  nachrichtenEinstellungen: () => call<NewsSettings>("/nachrichten/einstellungen"),
  nachrichtenEinstellungenSpeichern: (v: NewsSettings) =>
    call<NewsSettings>("/nachrichten/einstellungen", { method: "PUT", body: JSON.stringify(v) }),
  mailsHeute: () => call<MailDigest[]>("/mails/heute"),
  mailsHeuteNeu: () => post<MailDigest[]>("/mails/heute"),
  aufraeumenVorschau: (accountId: string) =>
    call<MailCleanupPreview>(`/postfaecher/${encodeURIComponent(accountId)}/aufraeumen`),
  aufraeumen: (accountId: string, token: string, groups: string[]) =>
    post<{ archived: number; logId: string }>(
      `/postfaecher/${encodeURIComponent(accountId)}/aufraeumen`,
      { token, groups },
    ),
  mailsAbrufen: (jetzt = false) =>
    post<{ neu: number }>(`/mails/abrufen${jetzt ? "?jetzt=1" : ""}`),
  vertraege: () => call<Contract[]>("/vertraege"),
  vertrag: (id: string) => call<Contract>(`/vertraege/${encodeURIComponent(id)}`),
  kuendigungVorschau: (id: string, fields: LetterFields) =>
    post<{ model: LetterModel; text: string }>(`/vertraege/${encodeURIComponent(id)}/kuendigung`, {
      fields,
    }),
  /** PDF des Briefs (zum Herunterladen, nichts wird abgelegt oder gesendet) */
  kuendigungPdf: async (id: string, fields: LetterFields) => {
    const res = await fetch(`/api/vertraege/${encodeURIComponent(id)}/kuendigung.pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const msg = await res
        .json()
        .then((j: { error?: string }) => j.error)
        .catch(() => undefined);
      throw new ApiError(res.status, msg ?? `Fehler ${res.status}`);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1];
    return { blob: await res.blob(), fileName: name ?? "Kuendigung.pdf" };
  },
  brief: () => call<{ senderName: string; senderAddress: string }>("/einstellungen/brief"),
  briefSpeichern: (value: { senderName: string; senderAddress: string }) =>
    call<{ senderName: string; senderAddress: string }>("/einstellungen/brief", {
      method: "PUT",
      body: JSON.stringify(value),
    }),
  vertragAnlegen: (c: ContractInput) => post<Contract>("/vertraege", c),
  vertragAendern: (id: string, patch: ContractPatch) =>
    call<Contract>(`/vertraege/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  vertragLoeschen: (id: string) => call<void>(`/vertraege/${id}`, { method: "DELETE" }),
  /** Nach verpasster Frist: Todo und Termin für die nächste Frist sicherstellen */
  vertragErinnern: (id: string) => post<Contract>(`/vertraege/${id}/erinnerung`),
  neueMails: () => call<{ connected: boolean; mails: NewMail[] }>("/google/mails/neu"),
  openrouter: (neu = false) =>
    call<OpenRouterAccountInfo>(`/verbrauch/openrouter${neu ? "?neu=1" : ""}`),
  verbrauch: () => call<UsageSummary>("/verbrauch"),
  werkzeuge: () =>
    call<
      {
        name: string;
        label: string;
        category: "intern" | "struktur" | "destruktiv" | "aussenwirkung";
      }[]
    >("/werkzeuge"),
  fruehereGespraeche: () => call<ArchivedSession[]>("/chat/sessions"),
  fruehereGespraech: (id: string) =>
    call<ArchivedSession & { messages: import("ai").UIMessage[] }>(`/chat/sessions/${id}`),
  neueSession: () => post<{ id: string }>("/chat/session"),
  session: () => call<{ id: string; messages: import("ai").UIMessage[] }>("/chat/session"),
};

/**
 * Zähler, der hochgezählt wird, wenn sich Daten geändert haben (z. B. nach einer Chat-Antwort),
 * damit alle Ansichten neu laden.
 */
const listeners = new Set<() => void>();
export function bumpData() {
  for (const l of listeners) l();
}

/** Lädt Daten und lädt sie neu, wenn `bumpData` aufgerufen wird oder sich `deps` ändern. */
export function useApi<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const key = JSON.stringify(deps);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      loadRef
        .current()
        .then((d) => {
          setData(d);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Fehler")),
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: key löst bei geänderten deps neu aus
  useEffect(() => {
    refresh();
    listeners.add(refresh);
    return () => {
      listeners.delete(refresh);
    };
  }, [refresh, key]);

  return { data, error, refresh };
}

export const haptic = () => navigator.vibrate?.(4);

/** Vom iPhone geteilt (Kurzbefehl „An Frieda“) */
export type SharedItem = {
  id: string;
  kind: "text" | "link" | "datei" | "sprache";
  title: string | null;
  text: string | null;
  url: string | null;
  documentId: string | null;
  openedAt: string | null;
  createdAt: string;
};
