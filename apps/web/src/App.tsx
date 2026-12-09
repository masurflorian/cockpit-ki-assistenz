import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Route, Switch, useLocation } from "wouter";
import { api, bumpData, type Duplicate, uploadDocuments, useApi } from "./api";
import { AttachContext, AttachMenu, type AttachMenuState, type Attachment } from "./attach";
import { AddMenu } from "./chat/AddMenu";
import { ChatSheet } from "./chat/ChatSheet";
import { DuplicateCard } from "./chat/DuplicateCard";
import {
  AssistantNameContext,
  ChatActionsContext,
  PageDetailContext,
  type PickKind,
  ToastContext,
} from "./context";
import { Buero } from "./pages/buero/Buero";
import { Dokument } from "./pages/buero/Dokument";
import { Kuendigung } from "./pages/buero/Kuendigung";
import { Mail } from "./pages/buero/Mail";
import { NewDocSheet } from "./pages/buero/NewDocSheet";
import { Ordner } from "./pages/buero/Ordner";
import { Vertrag } from "./pages/buero/Vertrag";
import { EssenTab } from "./pages/essen/Essen";
import { Rezept } from "./pages/essen/Rezept";
import { Home } from "./pages/home/Home";
import { Ich } from "./pages/Ich";
import { Kalender } from "./pages/kalender/Kalender";
import { Termin } from "./pages/kalender/Termin";
import { Liste } from "./pages/listen/Liste";
import { Listen } from "./pages/listen/Listen";
import { Notiz } from "./pages/listen/Notiz";
import { Nachrichten } from "./pages/nachrichten/Nachrichten";
import { Placeholder } from "./pages/Placeholder";
import { Suche } from "./pages/Suche";
import { ScannerSheet } from "./scanner/ScannerSheet";
import { useSharedInbox } from "./sharedInbox";
import { useDesktop } from "./shell/desktop";
import { Foot, SearchAction, SideNav, TopBar } from "./shell/Shell";
import { useSwipe } from "./shell/swipe";
import { TABS, Tabs, tabOf } from "./shell/tabs";
import { neighbour, TOPICS, type TopicKey, topicOf } from "./shell/topics";
import { useViewportGap } from "./viewport";

export { TABS };

/** Wohin führt Wischen? Erst zwischen den Reitern, am Rand zum Nachbarthema */
export function swipeTarget(path: string, dir: 1 | -1): string | null {
  const topic = topicOf(path);
  if (!topic) return null;
  const tabs = TABS[topic];
  if (tabs) {
    const i = tabs.findIndex((t) => t.key === tabOf(path, topic));
    const next = tabs[i + dir];
    if (next) return `/${topic}/${next.key}`;
  }
  const n = neighbour(topic, dir);
  if (!n) return null;
  const t = TOPICS.find((x) => x.key === n);
  const nTabs = TABS[n];
  // Von rechts kommend landet man auf dem letzten Reiter, von links auf dem ersten
  if (nTabs) return `/${n}/${(dir === 1 ? nTabs[0] : nTabs[nTabs.length - 1])?.key}`;
  return t?.path ?? null;
}

// Zeitpunkt des letzten „Zurück/Vor“ im Verlauf. Schon beim Laden angemeldet, damit es vor dem Router
// feststeht (der zeichnet beim selben Ereignis sofort neu)
let lastPop = 0;
if (typeof window !== "undefined")
  window.addEventListener("popstate", () => {
    lastPop = Date.now();
  });

const weekday = () => new Date().toLocaleDateString("de-DE", { weekday: "long" });

/** Fertige Themen (die übrigen sind bis zu ihrer Etappe Platzhalter) */
const TOPIC_CONTENT: Partial<Record<TopicKey, ReactNode>> = {
  home: <Home />,
  essen: <EssenTab />,
  listen: <Listen />,
};

function TopicPage({ topic }: { topic: TopicKey }) {
  const t = TOPICS.find((x) => x.key === topic);
  const title = topic === "home" ? `Dein ${weekday()}` : (t?.title ?? "");
  const content = TOPIC_CONTENT[topic];
  if (content)
    return (
      <>
        <TopBar title={title} action={topic === "home" ? <SearchAction /> : undefined} />
        {TABS[topic] && <Tabs topic={topic} />}
        {content}
      </>
    );
  return (
    <Placeholder title={title} icon={t?.icon} search={topic === "home"}>
      {TABS[topic] && <Tabs topic={topic} />}
    </Placeholder>
  );
}

export function App() {
  useViewportGap();
  const desktop = useDesktop();
  const [path, go] = useLocation();
  // ⌘K / Strg+K: Suche
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        go("/suche");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);
  const name = useApi(api.health).data?.name?.trim() || "Assistentin";
  const [detail, setDetail] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  // Mikrofon der Chat-Leiste: öffnet den Chat und startet die Aufnahme
  const [recordRequest, setRecordRequest] = useState(0);
  // Lange drücken auf ein Objekt: Menü, danach hängt es an der nächsten Chat-Nachricht
  const [attachMenu, setAttachMenu] = useState<AttachMenuState>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const closeAttachMenu = useCallback(() => setAttachMenu(null), []);
  const discuss = (a: Attachment) => {
    setAttachMenu(null);
    setAttachment(a);
    setChatOpen(true);
  };

  // Vom iPhone geteilt (Kurzbefehl „An Frieda“): hängt beim Öffnen am Chat
  useSharedInbox(discuss, (n) =>
    setToast(n === 1 ? "Noch 1 weiteres Geteiltes" : `Noch ${n} weitere Geteilte`),
  );

  // Foto oder PDF: ablegen und an die nächste Nachricht hängen
  const galleryInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  // Wohin das nächste Dokument geht: in den Chat (Plus-Menü) oder in die Ablage (Büro › „+“)
  const uploadTarget = useRef<"chat" | "ablage">("chat");
  const [newDocs, setNewDocs] = useState<string[]>([]);
  const pickDocument = useCallback((kind: PickKind, target: "chat" | "ablage" = "chat") => {
    uploadTarget.current = target;
    if (kind === "scannen") {
      setScannerOpen(true);
      return;
    }
    ({ galerie: galleryInput, dokument: fileInput, kamera: cameraInput })[kind].current?.click();
  }, []);
  const discussNew = (doc: { id: string; name: string }) =>
    uploadTarget.current === "ablage"
      ? setNewDocs((list) => [...list, doc.id])
      : discuss({ kind: "dokument", label: doc.name, detail: "gerade abgelegt", ref: doc.id });
  const afterUpload = ({
    created,
    duplicates: twins,
  }: Awaited<ReturnType<typeof uploadDocuments>>) => {
    setDuplicates(twins);
    bumpData();
    if (uploadTarget.current === "ablage")
      setNewDocs((list) => [...list, ...created.map((d) => d.id)]);
    else if (created[0]) discussNew(created[0]);
  };
  const onDocPicked = async (files: FileList | null, input: HTMLInputElement | null) => {
    if (!files || files.length === 0) return;
    try {
      const result = await uploadDocuments([...files]);
      if (input) input.value = "";
      afterUpload(result);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Hochladen fehlgeschlagen");
    }
  };
  const [toast, setToast] = useState<string | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [slide, setSlide] = useState("");
  const scr = useRef<HTMLDivElement>(null);
  const prevPath = useRef(path);

  const flash = useCallback((text: string) => setToast(text), []);
  // Seiten, die die Assistentin öffnen darf (der Server prüft zusätzlich)
  const goTo = useCallback(
    (target: string) => {
      if (!target.startsWith("/") || target.startsWith("//")) return;
      go(target);
      setChatOpen(false);
    },
    [go],
  );
  const chatActions = {
    ask: useCallback((text: string) => {
      setPrompt(text);
      setChatOpen(true);
    }, []),
    open: goTo,
    pickDocument,
    openChat: () => setChatOpen(true),
    discuss,
  };
  const area = (() => {
    const topic = topicOf(path);
    if (!topic) {
      // Unterseiten gehören zu einem Thema (Kontext für den Chat)
      const DETAIL: [string, string][] = [
        ["/dokument", "Büro · Dokumente"],
        ["/vertrag", "Büro · Verträge"],
        ["/mail", "Büro · Mails"],
        ["/termin", "Kalender"],
        ["/rezept", "Essen · Rezepte"],
        ["/liste", "Listen"],
        ["/notiz", "Listen"],
        ["/ich", "Ich"],
        ["/suche", "Suche"],
        ["/nachrichten", "Nachrichten"],
      ];
      return DETAIL.find(([p]) => path.startsWith(p))?.[1] ?? "Detail";
    }
    const t = TOPICS.find((x) => x.key === topic);
    const tab = TABS[topic]?.find((x) => x.key === tabOf(path, topic));
    return tab ? `${t?.label} · ${tab.label}` : (t?.label ?? "");
  })();
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  // Scroll-Stand je Adresse: neue Seiten beginnen oben, „Zurück“ (Browser/Wischgeste) landet an der alten Stelle
  const scrollAt = useRef(new Map<string, number>());
  useEffect(() => {
    const el = scr.current;
    if (!el) return;
    const onScroll = () => scrollAt.current.set(prevPath.current, el.scrollTop);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const el = scr.current;
    if (!el || prevPath.current === path) return;
    const target = Date.now() - lastPop < 1000 ? (scrollAt.current.get(path) ?? 0) : 0;
    el.scrollTo({ top: 0 });
    if (target === 0) return;
    // Inhalte laden nach: kurz nachfassen, bis die Seite lang genug ist
    let tries = 0;
    const t = setInterval(() => {
      el.scrollTo({ top: target });
      if (Math.abs(el.scrollTop - target) < 2 || ++tries > 20) clearInterval(t);
    }, 50);
    return () => clearInterval(t);
  }, [path]);

  // Gleiten: Ziel rechts vom alten Thema/Reiter kommt von rechts, sonst von links
  useEffect(() => {
    const from = prevPath.current;
    prevPath.current = path;
    if (from === path) return;
    const order = TOPICS.flatMap((t) =>
      TABS[t.key] ? (TABS[t.key] ?? []).map((x) => `/${t.key}/${x.key}`) : [t.path],
    );
    const norm = (p: string) => {
      const topic = topicOf(p);
      if (!topic) return null;
      const tab = tabOf(p, topic);
      return tab ? `/${topic}/${tab}` : (TOPICS.find((t) => t.key === topic)?.path ?? null);
    };
    const a = order.indexOf(norm(from) ?? "");
    const b = order.indexOf(norm(path) ?? "");
    if (a < 0 || b < 0) return setSlide("");
    setSlide((s) => (b > a ? (s === "inR1" ? "inR2" : "inR1") : s === "inL1" ? "inL2" : "inL1"));
  }, [path]);

  const onSwipe = useCallback(
    (dir: 1 | -1) => {
      const target = swipeTarget(path, dir);
      if (target) go(target);
    },
    [path, go],
  );
  useSwipe(scr, onSwipe);

  return (
    <AssistantNameContext.Provider value={name}>
      <ToastContext.Provider value={flash}>
        <AttachContext.Provider value={setAttachMenu}>
          <ChatActionsContext.Provider value={chatActions}>
            <PageDetailContext.Provider value={setDetail}>
              <div className={`app${desktop ? " desk" : ""}`}>
                <div className="glow" />
                {desktop ? <SideNav current={topicOf(path)} /> : null}
                {/* Hülle scrollt, die Seite darin gleitet; die Fußleiste klebt unten in der Hülle, weil iOS in der
                    Home-Bildschirm-App unterhalb der Fensterhöhe nur scrollbaren Inhalt zeichnet (useViewportGap) */}
                <div className="scrwrap" ref={scr}>
                  <div className={`scr ${slide}`}>
                    <Switch>
                      <Route path="/">
                        <TopicPage topic="home" />
                      </Route>
                      <Route path="/buero/:reiter?">
                        <Buero />
                      </Route>
                      <Route path="/kalender">
                        <Kalender />
                      </Route>
                      <Route path="/essen/:reiter?">
                        <TopicPage topic="essen" />
                      </Route>
                      <Route path="/listen/:reiter?">
                        <TopicPage topic="listen" />
                      </Route>
                      <Route path="/nachrichten">
                        <Nachrichten />
                      </Route>
                      <Route path="/suche">
                        <Suche />
                      </Route>
                      <Route path="/ich/:seite?">
                        <Ich />
                      </Route>
                      <Route path="/dokument/:id">
                        <Dokument />
                      </Route>
                      <Route path="/dokumente/:ordner">
                        <Ordner />
                      </Route>
                      <Route path="/mail/:id">
                        <Mail />
                      </Route>
                      <Route path="/vertrag/:id/kuendigung">
                        <Kuendigung />
                      </Route>
                      <Route path="/vertrag/:id">
                        <Vertrag />
                      </Route>
                      <Route path="/termin/:id">
                        <Termin />
                      </Route>
                      <Route path="/rezept/:id">
                        <Rezept />
                      </Route>
                      <Route path="/liste/:id">
                        <Liste />
                      </Route>
                      <Route path="/notiz/:id">
                        <Notiz />
                      </Route>
                      <Route>
                        <Placeholder
                          title="Nicht gefunden"
                          back="/"
                          text="Diese Seite gibt es nicht."
                        />
                      </Route>
                    </Switch>
                  </div>
                  {desktop ? null : (
                    <>
                      <Foot
                        current={topicOf(path)}
                        recording={false}
                        plusOpen={plusOpen}
                        onOpenChat={() => setChatOpen(true)}
                        onPlus={() => setPlusOpen((o) => !o)}
                        onMic={() => {
                          setChatOpen(true);
                          setRecordRequest((n) => n + 1);
                        }}
                      />
                    </>
                  )}
                </div>
                {!desktop && plusOpen ? <AddMenu onClose={() => setPlusOpen(false)} /> : null}
                <ChatSheet
                  open={chatOpen}
                  onClose={() => setChatOpen(false)}
                  name={name}
                  area={area}
                  detail={detail}
                  prompt={prompt}
                  onPromptSent={() => setPrompt(null)}
                  onNavigate={goTo}
                  attachment={attachment}
                  onAttachmentClear={() => setAttachment(null)}
                  recordRequest={recordRequest}
                  desktop={desktop}
                />
                {duplicates.length > 0 ? (
                  <div className="dups">
                    {duplicates.map((d) => (
                      <DuplicateCard
                        key={d.of.id + d.files.map((f) => f.name).join()}
                        dup={d}
                        onKept={discussNew}
                        onDone={() => setDuplicates((list) => list.filter((x) => x !== d))}
                      />
                    ))}
                  </div>
                ) : null}
                {newDocs[0] ? (
                  <NewDocSheet
                    key={newDocs[0]}
                    id={newDocs[0]}
                    onDone={() => setNewDocs((list) => list.slice(1))}
                  />
                ) : null}
                {scannerOpen ? (
                  <ScannerSheet onClose={() => setScannerOpen(false)} onUploaded={afterUpload} />
                ) : null}
                <div id="overlays" />
                <AttachMenu state={attachMenu} onClose={closeAttachMenu} onDiscuss={discuss} />
                {toast && (
                  <div className="toast" role="status">
                    {toast}
                  </div>
                )}
                <input
                  ref={galleryInput}
                  type="file"
                  hidden
                  multiple
                  accept="image/jpeg,image/png"
                  aria-label="Foto aus Galerie wählen"
                  onChange={(e) => void onDocPicked(e.target.files, e.target)}
                />
                <input
                  ref={cameraInput}
                  type="file"
                  hidden
                  accept="image/jpeg,image/png"
                  capture="environment"
                  aria-label="Foto aufnehmen"
                  onChange={(e) => void onDocPicked(e.target.files, e.target)}
                />
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  accept="application/pdf"
                  aria-label="Dokument auswählen"
                  onChange={(e) => void onDocPicked(e.target.files, e.target)}
                />
              </div>
            </PageDetailContext.Provider>
          </ChatActionsContext.Provider>
        </AttachContext.Provider>
      </ToastContext.Provider>
    </AssistantNameContext.Provider>
  );
}
