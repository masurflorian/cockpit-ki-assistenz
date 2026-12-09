import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from "ai";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { api, bumpData, useApi } from "../api";
import { type Attachment, attachmentLine, KIND_LABEL, parseAttachment } from "../attach";
import { useSheetDrag } from "../gestures";
import { Line } from "../icons";
import { useKeyboardInset } from "../viewport";
import { useVoiceRecorder, type VoiceResult, voiceMark, withUncertain } from "../voice";
import { AddMenu } from "./AddMenu";
import { ChatSendContext } from "./ChatSend";
import { DocumentAttachCard, ResultCards } from "./DocumentAttachCard";
import { PartBoundary } from "./PartBoundary";
import { RecipeCard, type RecipeCardData } from "./RecipeCard";
import { ResearchCard, type ResearchCardData } from "./ResearchCard";
import { RichText } from "./RichText";
import { ShoppingPickCard, type ShoppingPickData } from "./ShoppingPickCard";
import { useVoiceHint, VoiceBar, VoiceErrorBubble } from "./VoiceBar";
import { VoiceBubble, VoiceFixContext } from "./VoiceBubble";

/** Werkzeuge, deren Ergebnis eine eigene Karte im Chat zeigt (dann keine Werkzeugzeile) */
const CARD_TOOLS = new Set([
  "recherche_vorschlagen",
  "rezept_vorschlagen",
  "rezept_einkauf_vorschlagen",
  "woche_einkauf_vorschlagen",
]);

/** Werkzeugzeile nach getaner Arbeit (sonst gilt die Bezeichnung des Servers) */
const TOOL_LABEL: Record<string, string> = {
  heute_ueberblick: "Überblick geholt",
  todos_auflisten: "Todos angesehen",
  todo_anlegen: "Todo angelegt",
  todo_aendern: "Todo geändert",
  todo_erledigen: "Todo abgehakt",
  todo_loeschen: "Todo löschen",
  termine_auflisten: "Termine angesehen",
  termin_anlegen: "Termin angelegt",
  termin_aendern: "Termin geändert",
  termin_loeschen: "Termin löschen",
  kosten_ansehen: "Kosten angesehen",
  einkauf_auflisten: "Einkaufsliste angesehen",
  einkauf_hinzufuegen: "Auf die Einkaufsliste gesetzt",
  einkauf_abhaken: "Abgehakt",
  einkauf_leeren: "Einkaufsliste leeren",
  wissen_suchen: "Gedächtnis durchsucht",
  wissen_merken: "Gemerkt",
  wissen_vergessen: "Aus dem Gedächtnis entfernt",
  dokumente_suchen: "Dokumente durchsucht",
  dokument_lesen: "Dokument gelesen",
  vertraege_auflisten: "Verträge angesehen",
  vertrag_anlegen: "Vertrag angelegt",
  vertrag_aendern: "Vertrag geändert",
  listen_auflisten: "Listen angesehen",
  liste_anlegen: "Liste angelegt",
  liste_umbenennen: "Liste umbenannt",
  liste_loeschen: "Liste löschen",
  listeneintrag_anlegen: "In die Liste geschrieben",
  listeneintrag_abhaken: "Abgehakt",
  listeneintrag_loeschen: "Aus der Liste entfernt",
  notizen_auflisten: "Notizen angesehen",
  notiz_anlegen: "Notiz angelegt",
  notiz_aendern: "Notiz geändert",
  notiz_loeschen: "Notiz löschen",
  rezepte_auflisten: "Kochbuch angesehen",
  rezept_ansehen: "Rezept angesehen",
  wochenplan_ansehen: "Wochenplan angesehen",
  essen_planen: "Essen eingeplant",
  essen_entfernen: "Essen aus dem Wochenplan entfernt",
  gekocht_melden: "Als gekocht eingetragen",
};

/** Erste Zeile einer Sprachnachricht (`[Sprachnachricht 8s]`, alt: `[Sprachnachricht]`): so weiß die Assistentin, dass der Text aus der Spracherkennung kommt */
const VOICE_MARK_RE = /^\[Sprachnachricht(?: (\d+)s)?\]\n/;
const UNSURE_RE = /\n\[Unsicher erkannt: ([^\]]*)\]$/;

/** Lockere Sicht auf Nachrichtenteile (Tool-Teile haben je Tool andere Typen). */
interface LoosePart {
  type: string;
  text?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean };
  data?: { logId: string; title: string; created: boolean };
}

type Respond = (r: { id: string; approved: boolean; reason?: string }) => void;

export function ChatSheet({
  open,
  onClose,
  name,
  area,
  detail,
  prompt = null,
  onPromptSent = () => undefined,
  onNavigate = () => undefined,
  attachment = null,
  onAttachmentClear = () => undefined,
  recordRequest = 0,
  desktop = false,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  area: string;
  detail: string;
  /** Nachricht, die von außen im Namen von Tom gesendet werden soll */
  prompt?: string | null;
  onPromptSent?: () => void;
  /** Frieda will, dass die Oberfläche auf diese Seite wechselt */
  onNavigate?: (path: string) => void;
  /** Bezug (lange drücken), geht mit der nächsten Nachricht mit */
  attachment?: Attachment | null;
  onAttachmentClear?: () => void;
  /** Zähler: jede Erhöhung öffnet den Chat und startet die Aufnahme (Mikrofon der Chat-Leiste) */
  recordRequest?: number;
  /** Desktop: feste Spalte rechts statt Sheet */
  desktop?: boolean;
}) {
  const [session, setSession] = useState<{ id: string; messages: UIMessage[] } | null>(null);
  const [loadError, setLoadError] = useState("");
  const sheetRef = useRef<HTMLElement>(null);
  const drag = useSheetDrag(sheetRef, onClose);
  const keyboardOpen = useKeyboardInset();
  const visible = open || desktop;

  useEffect(() => {
    if (!visible || session) return;
    api
      .session()
      .then(setSession)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Fehler"));
  }, [visible, session]);

  // Esc schließt das Chat-Sheet (nicht die Spalte am Desktop); liegt ein Sheet oder Menü darüber, zuerst dieses
  useEffect(() => {
    if (!open || desktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[role=dialog], [role=menu]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, desktop, onClose]);

  const initial = name.charAt(0).toUpperCase();
  return (
    <>
      {open && !desktop ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Chat schließen"
          className="scrim"
          style={{ zIndex: 25 }}
          onClick={onClose}
        />
      ) : null}
      <section
        ref={sheetRef}
        className={`sheet${desktop ? " sheet-desk" : ""}${keyboardOpen ? " sheet-kb" : ""}`}
        hidden={!visible}
        aria-label={`Chat mit ${name}`}
      >
        {/* Griff und Kopfzeile: nach unten wischen schließt den Chat (iPhone) */}
        <div className={desktop ? undefined : "sheet-top"} {...(desktop ? {} : drag)}>
          {desktop ? null : (
            <button className="grip" type="button" aria-label="Chat schließen" onClick={onClose} />
          )}
          <div className="shead">
            <span className="av" aria-hidden="true">
              {initial}
            </span>
            <div className="grow" style={{ display: "flex", flexDirection: "column" }}>
              <strong style={{ fontSize: "calc(17px * var(--text-scale))" }}>{name}</strong>
              <span className="meta ell">Kontext: {area}</span>
            </div>
            <Link className="ib" href="/ich/gespraeche" aria-label="Verlauf" onClick={onClose}>
              <Line name="history" />
            </Link>
            <button
              className="new"
              type="button"
              onClick={() =>
                api
                  .neueSession()
                  .then(() => setSession(null))
                  .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Fehler"))
              }
            >
              <Line name="new" />
              Neu
            </button>
            {desktop ? null : (
              <button className="ib" type="button" aria-label="Chat schließen" onClick={onClose}>
                <Line name="collapse" />
              </button>
            )}
          </div>
        </div>
        {loadError ? (
          <p className="note warnbox" role="alert" style={{ margin: 12 }}>
            {loadError}
          </p>
        ) : null}
        {session ? (
          <ChatBody
            key={session.id}
            sessionId={session.id}
            initial={session.messages}
            name={name}
            area={area}
            detail={detail}
            prompt={prompt}
            onPromptSent={onPromptSent}
            onNavigate={onNavigate}
            attachment={attachment}
            onAttachmentClear={onAttachmentClear}
            open={visible}
            recordRequest={recordRequest}
          />
        ) : null}
      </section>
    </>
  );
}

function ChatBody({
  sessionId,
  initial,
  name,
  area,
  detail,
  prompt,
  onPromptSent,
  onNavigate,
  attachment,
  onAttachmentClear,
  open,
  recordRequest,
}: {
  open: boolean;
  recordRequest: number;
  attachment: Attachment | null;
  onAttachmentClear: () => void;
  sessionId: string;
  initial: UIMessage[];
  name: string;
  area: string;
  detail: string;
  prompt: string | null;
  onPromptSent: () => void;
  onNavigate: (path: string) => void;
}) {
  // Bereich plus, falls vorhanden, was genau offen ist; wird bei jeder Nachricht frisch gelesen
  const areaRef = useRef(area);
  areaRef.current = detail ? `${area} – ${detail}` : area;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        // Nur die neueste Nachricht schicken: der Verlauf liegt serverseitig, nur der Server ist maßgeblich.
        prepareSendMessagesRequest: ({ messages }) => ({
          body: { message: messages[messages.length - 1], area: areaRef.current },
        }),
      }),
    [],
  );

  // Jede Freigabe wird nur einmal automatisch gesendet. Ohne diese Sperre würde der Chat bei einer
  // Serverantwort ohne Ergebnis (Fehler, Abbruch) dieselbe Freigabe endlos wiederholen.
  const sentApprovals = useRef(new Set<string>());
  const sendOnce = ({ messages: msgs }: { messages: UIMessage[] }) => {
    if (!lastAssistantMessageIsCompleteWithApprovalResponses({ messages: msgs })) return false;
    const last = msgs.at(-1);
    const ids = ((last?.parts ?? []) as unknown as LoosePart[])
      .filter((p) => p.state === "approval-responded" && p.approval)
      .map((p) => (p.approval as { id: string }).id);
    const fresh = ids.filter((id) => !sentApprovals.current.has(id));
    for (const id of fresh) sentApprovals.current.add(id);
    return fresh.length > 0;
  };

  const [addOpen, setAddOpen] = useState(false);
  const {
    messages,
    sendMessage,
    regenerate,
    status,
    error,
    stop,
    addToolApprovalResponse,
    setMessages,
    clearError,
  } = useChat({
    id: sessionId,
    messages: initial,
    transport,
    sendAutomaticallyWhen: sendOnce,
    onFinish: () => bumpData(),
    onData: (part) => {
      // Nur live während der Antwort, nie beim erneuten Laden des Verlaufs
      if (part.type === "data-navigate") {
        const path = (part.data as { path?: unknown } | undefined)?.path;
        if (typeof path === "string") onNavigate(path);
      }
    },
  });

  // Wechselt man während der Antwort in eine andere App, kappt iOS die Verbindung („Load failed“). Der Server
  // schreibt die Antwort trotzdem fertig: Bei einem Netzfehler holen wir den Verlauf dort ab, statt den Fehler zu zeigen.
  const networkError =
    error instanceof TypeError ||
    /load failed|failed to fetch|network|abgebrochen/i.test(error?.message ?? "");
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur bei neuem Netzfehler und beim Zurückkehren
  useEffect(() => {
    if (!networkError) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = async (left: number) => {
      if (stopped || document.visibilityState === "hidden") return;
      try {
        const s = await api.session();
        if (stopped) return;
        if (s.id === sessionId && s.messages.at(-1)?.role === "assistant") {
          setMessages(s.messages);
          clearError();
          bumpData();
          return;
        }
      } catch {
        // offline oder Server nicht erreichbar: unten erneut versuchen
      }
      if (left > 0) timer = setTimeout(() => void pull(left - 1), 3000);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void pull(10);
    };
    document.addEventListener("visibilitychange", onVisible);
    void pull(10);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [networkError]);

  const werkzeuge = useApi(api.werkzeuge);
  const actionLabels = useMemo(
    () => Object.fromEntries((werkzeuge.data ?? []).map((w) => [w.name, w.label])),
    [werkzeuge.data],
  );

  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  // Nach unten folgen nur, wenn man unten ist oder gerade selbst gesendet hat. Sonst kann man
  // während einer Antwort nicht hochscrollen (jedes neue Wortstück zog die Liste zurück).
  const listRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const toBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setShowLatest(false);
  };
  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setShowLatest(false);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: bei jeder Änderung prüfen
  useEffect(() => {
    if (atBottom.current) toBottom();
    else setShowLatest(true);
  }, [messages, status]);

  // Eingabefeld wächst mit dem Text bis MAX_LINES Zeilen, danach scrollt es innen
  // biome-ignore lint/correctness/useExhaustiveDependencies: bei jeder Textänderung neu messen
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const border = el.offsetHeight - el.clientHeight;
    const want = el.scrollHeight + border;
    const cssMax = Number.parseFloat(getComputedStyle(el).maxHeight);
    const max = Number.isFinite(cssMax) ? cssMax : Number.POSITIVE_INFINITY;
    el.style.height = `${Math.min(want, max)}px`;
    el.style.overflowY = want > max ? "auto" : "hidden";
  }, [text]);

  // Neu angehängtes Objekt: gleich ins Eingabefeld, damit man dazu schreiben kann
  useEffect(() => {
    if (attachment) inputRef.current?.focus();
  }, [attachment]);

  // Kamera und Mikrofon machen Platz, solange man schreibt
  const writing = focused || text.length > 0;

  // IDs aus früheren Listen-Ergebnissen → lesbare Titel für Freigabe-Karten
  const titles = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of messages) {
      for (const p of m.parts as unknown as LoosePart[]) {
        if (p.state !== "output-available") continue;
        const out = p.output as { liste?: unknown[] } | unknown[] | undefined;
        const rows = Array.isArray(out) ? out : (out?.liste ?? []);
        for (const r of rows as { id?: string; titel?: string; name?: string }[]) {
          if (r?.id && (r.titel || r.name)) map.set(r.id, (r.titel ?? r.name) as string);
        }
      }
    }
    return map;
  }, [messages]);

  const busy = status === "submitted" || status === "streaming";

  // Von außen angestoßene Nachricht genau einmal senden, sobald der Chat bereit ist
  const promptSent = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur auf prompt/busy reagieren
  useEffect(() => {
    if (!prompt) {
      promptSent.current = null;
      return;
    }
    if (busy || promptSent.current === prompt) return;
    promptSent.current = prompt;
    onPromptSent();
    atBottom.current = true;
    sendMessage({ text: prompt });
  }, [prompt, busy]);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setText("");
    atBottom.current = true; // own message: always jump to it
    sendMessage({ text: attachment ? `${attachmentLine(attachment)}\n${t}` : t });
    if (attachment) onAttachmentClear();
  };

  // Sprachnachricht: der erkannte Text geht mit Markierung (und Dauer) an die Assistentin, damit sie Verhörer
  // selbst auffängt (Rückfragen bei Unsinn und unsicheren Wörtern)
  const voiceSettings = useApi(api.einstellungen);
  const sendDirect = voiceSettings.data?.assistant?.voice?.sendDirect ?? false;
  const markUncertain = voiceSettings.data?.assistant?.voice?.markUncertain ?? true;
  const sendVoice = (r: VoiceResult) => {
    // Nur Wörter, die nach dem Prüfen noch im Text stehen
    const words = markUncertain ? r.uncertain.filter((w) => r.text.includes(w)) : [];
    const body = withUncertain(r.text, words);
    if (busy) {
      // Sie antwortet gerade: Text ins Feld, damit nichts verloren geht
      setText((x) => (x ? `${x} ${r.text}` : r.text));
      return;
    }
    atBottom.current = true;
    const lines = [
      attachment ? attachmentLine(attachment) : null,
      voiceMark(r.durationSec),
      body,
    ].filter(Boolean);
    sendMessage({ text: lines.join("\n") });
    if (attachment) onAttachmentClear();
  };
  // Korrektur eines unsicher gehörten Wortes geht als neue Nachricht an die Assistentin (nur wenn sie frei ist)
  const voiceFix = useMemo(
    () =>
      busy
        ? null
        : {
            send: (t: string) => {
              atBottom.current = true;
              sendMessage({ text: t });
            },
          },
    [busy, sendMessage],
  );
  const voice = useVoiceRecorder({ sendDirect, onResult: sendVoice });
  const recording = voice.state === "recording";
  const voiceBusy = voice.state !== "idle" && voice.state !== "error";
  const hint = useVoiceHint(recording);
  // Mikrofon der Chatleiste: Chat öffnet sich und die Aufnahme startet
  const lastRecordRequest = useRef(recordRequest);
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur auf neue Anfragen reagieren
  useEffect(() => {
    if (recordRequest === lastRecordRequest.current) return;
    lastRecordRequest.current = recordRequest;
    if (open && voice.state === "idle") void voice.start();
  }, [recordRequest, open]);
  const noMic = voice.error?.kind === "unsupported";
  // Sheet nach unten wischen oder Chat schließen während der Aufnahme: bricht ab
  useEffect(() => {
    if (!open && voice.state === "recording") voice.cancel();
  }, [open, voice.state, voice.cancel]);

  // Karten dürfen der Assistentin eine Nachricht schicken (Recherche fertig); nicht, solange sie antwortet
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const sendRef = useRef(sendMessage);
  sendRef.current = sendMessage;
  const sendFromCard = useRef((t: string) => {
    if (busyRef.current) return false;
    atBottom.current = true;
    sendRef.current({ text: t });
    return true;
  });

  return (
    <ChatSendContext.Provider value={sendFromCard.current}>
      <VoiceFixContext.Provider value={voiceFix}>
        <div className="msgs" ref={listRef} onScroll={onListScroll}>
          {messages.length === 0 ? (
            <div className="fr">
              Hallo, ich bin {name}. Sag mir, was du brauchst, oder sprich mir eine Nachricht:
              Mikrofon antippen, sprechen, nochmal antippen.
            </div>
          ) : null}
          {messages.map((m) =>
            (m.parts as unknown as LoosePart[]).map((p, i) => (
              <Part
                // biome-ignore lint/suspicious/noArrayIndexKey: Teile haben keine eigene ID
                key={`${m.id}-${i}`}
                part={p}
                role={m.role}
                respond={addToolApprovalResponse as Respond}
                titles={titles}
                actionLabels={actionLabels}
              />
            )),
          )}
          {status === "submitted" ? <p className="typing">{name} schreibt …</p> : null}
          {error ? (
            <div className="note warnbox" role="alert">
              {error.message || "Etwas ist schiefgegangen."}{" "}
              <button type="button" className="undo" onClick={() => regenerate()}>
                Erneut
              </button>
            </div>
          ) : null}
        </div>
      </VoiceFixContext.Provider>
      {showLatest ? (
        <button type="button" className="pill latest" onClick={toBottom}>
          Neueste
        </button>
      ) : null}
      {voice.error ? (
        <VoiceErrorBubble
          voice={voice}
          onKeyboard={() => {
            voice.dismiss();
            inputRef.current?.focus();
          }}
        />
      ) : null}
      {voice.notice ? (
        <p className="vc-notice" role="status">
          {voice.notice}
          {voice.canRestore ? (
            <>
              {" · "}
              <button type="button" className="undo" onClick={voice.restore}>
                Zurückholen
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {hint ? <p className="vc-hint">{hint}</p> : null}
      {attachment?.kind === "dokument" && attachment.ref ? (
        <DocumentAttachCard id={attachment.ref} />
      ) : null}
      {attachment ? (
        <div className="attach">
          <span className="mechip">{KIND_LABEL[attachment.kind]}</span>
          <span className="ell">{attachment.label}</span>
          <button
            type="button"
            className="iconbtn"
            aria-label="Anhang entfernen"
            onClick={onAttachmentClear}
          >
            <Line name="close" />
          </button>
        </div>
      ) : null}
      {voiceBusy ? <VoiceBar voice={voice} narrow={false} rail={false} /> : null}
      <form className="comp" onSubmit={send} hidden={voiceBusy}>
        {addOpen && !voiceBusy ? <AddMenu inChat onClose={() => setAddOpen(false)} /> : null}
        <button
          type="button"
          className="ib"
          onClick={() => setAddOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={addOpen}
          aria-label="Hinzufügen: Datei, Foto aus Galerie oder Kamera"
          hidden={writing}
        >
          <Line name="plus" />
        </button>
        <textarea
          ref={inputRef}
          className="field"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            // Am Handy macht Enter einen Zeilenumbruch (gesendet wird mit dem Pfeil);
            // am Rechner sendet Enter, Umschalt+Enter macht einen Zeilenumbruch.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            if (matchMedia("(pointer: coarse)").matches) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          placeholder={
            attachment
              ? attachment.kind === "tag"
                ? "Was steht an diesem Tag an?"
                : `Was soll ${name} damit tun?`
              : `Schreib ${name} …`
          }
          aria-label="Nachricht"
          enterKeyHint="enter"
          disabled={voiceBusy}
        />
        {busy ? (
          <button type="button" className="ib" onClick={() => stop()} aria-label="Stoppen">
            <Line name="stop" />
          </button>
        ) : writing || noMic ? (
          <button type="submit" className="ib mic" aria-label="Senden" disabled={!text.trim()}>
            <Line name="send" />
          </button>
        ) : (
          <button
            type="button"
            className="ib mic"
            aria-label="Sprachnachricht aufnehmen"
            onClick={() => void voice.start()}
          >
            <Line name="mic" />
          </button>
        )}
      </form>
    </ChatSendContext.Provider>
  );
}

/** Frühere Gespräche: nur lesen, ohne Freigabe-Knöpfe. */
export function Transcript({ messages }: { messages: UIMessage[] }) {
  return (
    <div className="msgs msgs-plain">
      {messages.map((m) =>
        (m.parts as unknown as LoosePart[]).map((p, i) => (
          <Part
            // biome-ignore lint/suspicious/noArrayIndexKey: Teile haben keine eigene ID
            key={`${m.id}-${i}`}
            part={p}
            role={m.role}
            respond={() => undefined}
            titles={new Map()}
            actionLabels={{}}
            readOnly
          />
        )),
      )}
    </div>
  );
}

type PartProps = {
  part: LoosePart;
  role: string;
  respond: Respond;
  titles: Map<string, string>;
  actionLabels: Record<string, string>;
  readOnly?: boolean;
};

function Part(props: PartProps) {
  return (
    <PartBoundary>
      <PartView {...props} />
    </PartBoundary>
  );
}

function PartView({ part, role, respond, titles, actionLabels, readOnly }: PartProps) {
  if (part.type === "text") {
    if (!part.text) return null;
    return role === "user" ? (
      <div className="me">
        <UserText text={part.text} />
      </div>
    ) : (
      <div className="fr">
        <RichText text={part.text} />
      </div>
    );
  }
  if (part.type === "data-remembered" && part.data) return <Remembered data={part.data} />;
  if (part.type === "data-researchRequest" && part.data) {
    return readOnly ? null : <ResearchCard data={part.data as unknown as ResearchCardData} />;
  }
  if (part.type === "data-shoppingPick" && part.data) {
    return readOnly ? null : <ShoppingPickCard data={part.data as unknown as ShoppingPickData} />;
  }
  if (part.type === "data-recipeProposal" && part.data) {
    return readOnly ? null : <RecipeCard data={part.data as unknown as RecipeCardData} />;
  }
  if (!part.type.startsWith("tool-")) return null;

  const tool = part.type.slice(5);
  const label = TOOL_LABEL[tool] ?? actionLabels[tool] ?? tool;

  if (part.state === "approval-requested" && readOnly) {
    return <div className="stat">{label}: wartete auf Freigabe</div>;
  }
  if (part.state === "approval-requested" && part.approval) {
    const approval = part.approval;
    const id = (part.input as { id?: string } | undefined)?.id;
    const title = id ? titles.get(id) : undefined;
    return (
      <section className="approve" aria-label="Freigabe nötig">
        <span className="cap" style={{ margin: 0 }}>
          Freigabe nötig
        </span>
        <span>
          {actionLabels[tool] ?? label}
          {title ? `: „${title}“` : ""}?
        </span>
        {title ? null : <pre className="approve-input">{summarize(part.input)}</pre>}
        <div className="btnrow">
          <button
            type="button"
            className="btn"
            onClick={() => respond({ id: approval.id, approved: true })}
          >
            Ja, ausführen
          </button>
          <button
            type="button"
            className="btn btn2"
            onClick={() =>
              respond({ id: approval.id, approved: false, reason: "Vom Nutzer abgelehnt" })
            }
          >
            Nein
          </button>
        </div>
      </section>
    );
  }
  if (part.state === "output-denied" || part.approval?.approved === false) {
    return <div className="stat">{label}: abgelehnt, nichts passiert.</div>;
  }
  if (part.state === "output-error") {
    return (
      <div className="stat">
        {label}: {part.errorText}
      </div>
    );
  }
  if (part.state === "output-available") {
    // „Gemerkt“ und die Karten haben eigene Hinweise
    if (tool === "wissen_merken" || CARD_TOOLS.has(tool)) return null;
    return (
      <>
        <div className="stat">
          <Line name="check" />
          {label}
        </div>
        <ResultCards tool={tool} output={part.output} />
      </>
    );
  }
  return <div className="stat">… {label}</div>;
}

function summarize(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  return Object.entries(input as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");
}

/** „Gemerkt“-Hinweis mit Rückgängig (DESIGN.md). */
function Remembered({ data }: { data: { logId: string; title: string; created: boolean } }) {
  const [undone, setUndone] = useState(false);
  const [err, setErr] = useState("");
  const toggle = async () => {
    try {
      await (undone ? api.wiederherstellen(data.logId) : api.rueckgaengig(data.logId));
      setUndone(!undone);
      setErr("");
      bumpData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Fehler");
    }
  };
  return (
    <div className="stat">
      <Line name="check" />
      <span className={undone ? "done" : ""}>
        {data.created ? "Gemerkt" : "Ergänzt"}: {data.title}
      </span>
      <button type="button" className="undo" onClick={toggle}>
        {undone ? "Wiederherstellen" : "Rückgängig"}
      </button>
      {err ? <span className="warn"> {err}</span> : null}
    </div>
  );
}

/** User message: an attachment line ("[Bezug: …]") is shown as a chip above the text. */
function UserText({ text }: { text: string }) {
  if (/^\[Recherche fertig: [^\]]+\]$/.test(text.trim())) return <>Die Recherche ist fertig.</>;
  const { chip, rest: afterChip } = parseAttachment(text);
  // Sprachnachricht: erste Zeile ist die Markierung (mit Dauer), die Blase zeigt Kopf und Text
  const mark = VOICE_MARK_RE.exec(afterChip);
  if (!mark)
    return chip ? (
      <>
        <span className="mechip">{chip}</span>
        {afterChip}
      </>
    ) : (
      text
    );
  // Die Zeile „[Unsicher erkannt: …]“ ist nur für die Assistentin; die Blase unterstreicht die Wörter
  const body = afterChip.slice(mark[0].length);
  const unsure = UNSURE_RE.exec(body);
  const words =
    unsure?.[1]
      ?.split(",")
      .map((w) => w.trim())
      .filter(Boolean) ?? [];
  return (
    <VoiceBubble
      text={unsure ? body.slice(0, unsure.index) : body}
      durationSec={mark[1] ? Number(mark[1]) : undefined}
      chip={chip ?? undefined}
      uncertain={words}
    />
  );
}
