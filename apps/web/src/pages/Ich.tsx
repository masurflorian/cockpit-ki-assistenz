import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { type ApprovalLevel, type Approvals, api, bumpData, useApi } from "../api";
import { useAssistantName, useToast } from "../context";
import { Line, type LineName } from "../icons";
import { TopBar } from "../shell/Shell";
import { Anzeige } from "./ich/Anzeige";
import { Benachrichtigungen } from "./ich/Benachrichtigungen";
import { DokumenteEinstellungen } from "./ich/DokumenteEinstellungen";
import { Gedaechtnis } from "./ich/Gedaechtnis";
import { Gespraeche } from "./ich/Gespraeche";
import { Google } from "./ich/Google";
import { NachrichtenEinstellungen } from "./ich/NachrichtenEinstellungen";
import { Postfaecher } from "./ich/Postfaecher";
import { System } from "./ich/System";
import { Teilen } from "./ich/Teilen";
import { Verbrauch } from "./ich/Verbrauch";
import { Placeholder } from "./Placeholder";

type Sub = {
  key: string;
  title: (name: string) => string;
  sub: (name: string) => string;
  icon: LineName;
};

/** Seiten unter „Ich“ (Reihenfolge wie im Prototyp, dazu frühere Gespräche) */
export const ICH_PAGES: Sub[] = [
  {
    key: "freigaben",
    title: () => "Freigaben",
    sub: (n) => `Was ${n} ohne Rückfrage darf`,
    icon: "shield",
  },
  {
    key: "aktivitaet",
    title: () => "Aktivität",
    sub: (n) => `Alles, was ${n} getan hat · Rückgängig`,
    icon: "undoArrow",
  },
  {
    key: "gedaechtnis",
    title: (n) => `${n}s Gedächtnis`,
    sub: () => "Gemerkte Fakten und deine Regeln",
    icon: "bulb",
  },
  {
    key: "gespraeche",
    title: () => "Frühere Gespräche",
    sub: () => "Verlauf, nur lesen",
    icon: "chat",
  },
  {
    key: "benachrichtigungen",
    title: () => "Benachrichtigungen",
    sub: () => "Tagesüberblick · Ruhezeit",
    icon: "bell",
  },
  {
    key: "verbrauch",
    title: () => "Verbrauch & Kosten",
    sub: () => "Modell · Websuche (Brave)",
    icon: "chart",
  },
  { key: "postfaecher", title: () => "Postfächer", sub: () => "Gmail", icon: "inbox" },
  {
    key: "nachrichten",
    title: () => "Nachrichten",
    sub: () => "Themen · Bundesland",
    icon: "chat",
  },
  { key: "google", title: () => "Google", sub: () => "Kalender und Gmail", icon: "google" },
  { key: "dokumente", title: () => "Dokumente", sub: () => "Dein Name · Privates", icon: "file" },
  {
    key: "teilen",
    title: (n) => `An ${n} teilen`,
    sub: () => "Kurzbefehl am iPhone",
    icon: "chat",
  },
  { key: "anzeige", title: () => "Anzeige", sub: () => "Schriftgröße", icon: "edit" },
  { key: "system", title: () => "System", sub: () => "Server · Backup · Speicher", icon: "shield" },
  { key: "name", title: () => "Name der Assistentin", sub: (n) => n, icon: "edit" },
];

function Overview() {
  const name = useAssistantName();
  return (
    <>
      <TopBar title="Ich" back="/" />
      <div className="card glass">
        {ICH_PAGES.map((p) => (
          <Link key={p.key} className="row" href={`/ich/${p.key}`}>
            <span className="rowic">
              <Line name={p.icon} />
            </span>
            <span className="grow">
              <span className="ell">{p.title(name)}</span>
              <span className="meta ell">{p.sub(name)}</span>
            </span>
            <Line name="chevron" className="chev" />
          </Link>
        ))}
      </div>
      <p className="meta" style={{ textAlign: "center", marginTop: 8 }}>
        Cockpit · läuft zu Hause · nur über Tailscale
      </p>
    </>
  );
}

// ---------- Freigaben ----------

const OPTIONS: [ApprovalLevel, string][] = [
  ["automatisch", "Einfach tun"],
  ["bestaetigen", "Vorher fragen"],
  ["gesperrt", "Nie"],
];

type Tool = { name: string; category: string };

/** Gruppen wie im Prototyp: entweder einzelne Werkzeuge (intern) oder eine ganze Kategorie */
export const APPROVAL_GROUPS: {
  key: string;
  label: string;
  tools?: (t: Tool) => boolean;
  category?: "destruktiv" | "aussenwirkung";
}[] = [
  {
    key: "termine",
    label: "Termine und Todos anlegen",
    tools: (t) => t.category === "intern" && /^(todo|termin)_/.test(t.name),
  },
  {
    key: "einkauf",
    label: "Einkauf, Listen und Notizen",
    tools: (t) =>
      t.category === "intern" && /^(einkauf|liste|listeneintrag|notiz|essen|gekocht)_/.test(t.name),
  },
  {
    key: "entwurf",
    label: "Mail-Entwürfe anlegen",
    tools: (t) => t.name === "mail_entwurf_anlegen",
  },
  { key: "loeschen", label: "Etwas löschen", category: "destruktiv" },
  { key: "aussen", label: "Etwas nach außen senden", category: "aussenwirkung" },
];

const ORDER: ApprovalLevel[] = ["automatisch", "bestaetigen", "gesperrt"];
/** Stufe einer Gruppe; sind die Werkzeuge verschieden eingestellt, zählt die strengste */
export function groupLevel(
  g: (typeof APPROVAL_GROUPS)[number],
  a: Approvals,
  tools: Tool[],
): ApprovalLevel {
  if (g.category) {
    const levels = [
      a[g.category],
      ...tools
        .filter((t) => t.category === g.category)
        .map((t) => a.tools[t.name] ?? a[g.category as "destruktiv"]),
    ];
    return levels.reduce((x, y) => (ORDER.indexOf(y) > ORDER.indexOf(x) ? y : x));
  }
  const mine = tools.filter((t) => g.tools?.(t));
  const levels = mine.map((t) => a.tools[t.name] ?? "automatisch");
  return levels.reduce((x, y) => (ORDER.indexOf(y) > ORDER.indexOf(x) ? y : x), "automatisch");
}

/** Neue Einstellung, wenn eine Gruppe auf `level` gestellt wird */
export function withGroupLevel(
  g: (typeof APPROVAL_GROUPS)[number],
  a: Approvals,
  tools: Tool[],
  level: ApprovalLevel,
): Approvals {
  const next: Approvals = { ...a, tools: { ...a.tools } };
  if (g.category) {
    next[g.category] = level;
    // Einzelwerte dieser Kategorie würden die Gruppe sonst überstimmen
    for (const t of tools) if (t.category === g.category) delete next.tools[t.name];
    return next;
  }
  for (const t of tools.filter((x) => g.tools?.(x))) {
    if (level === "automatisch") delete next.tools[t.name];
    else next.tools[t.name] = level;
  }
  return next;
}

function Freigaben() {
  const name = useAssistantName();
  const toast = useToast();
  const settings = useApi(api.einstellungen);
  const tools = useApi(api.werkzeuge).data ?? [];
  const [approvals, setApprovals] = useState<Approvals | null>(null);
  useEffect(() => {
    if (settings.data) setApprovals(settings.data.approvals);
  }, [settings.data]);

  const pick = async (g: (typeof APPROVAL_GROUPS)[number], level: ApprovalLevel) => {
    if (!approvals) return;
    const next = withGroupLevel(g, approvals, tools, level);
    setApprovals(next);
    try {
      const saved = await api.einstellungenSpeichern({ approvals: next });
      setApprovals(saved.approvals);
    } catch (e) {
      setApprovals(approvals);
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };

  return (
    <>
      <p className="meta" style={{ margin: 0 }}>
        Was {name} ohne Rückfrage tun darf. Geld bleibt immer gesperrt.
      </p>
      <div className="card glass">
        {APPROVAL_GROUPS.map((g) => {
          const cur = approvals ? groupLevel(g, approvals, tools) : null;
          return (
            <fieldset key={g.key} className="appr">
              <legend>{g.label}</legend>
              <div className="seg3">
                {OPTIONS.map(([level, label]) => (
                  <button
                    key={level}
                    type="button"
                    className={`s3${cur === level ? " on" : ""}`}
                    aria-pressed={cur === level}
                    disabled={!approvals}
                    onClick={() => void pick(g, level)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          );
        })}
        <div className="appr">
          <span style={{ fontSize: "calc(16px * var(--text-scale))", fontWeight: 600 }}>
            Geld bewegen
          </span>
          <div className="seg3" style={{ gridTemplateColumns: "1fr" }}>
            <button
              type="button"
              className="s3 on lockd"
              aria-pressed="true"
              onClick={() => toast(`Geld bewegt ${name} nie. Das lässt sich nicht ändern.`)}
            >
              Immer gesperrt
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- Aktivität ----------

const when = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => x.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(d) === day(now)) return `heute, ${time}`;
  if (day(d) === day(yesterday)) return `gestern, ${time}`;
  return `${d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}, ${time}`;
};

function Aktivitaet() {
  const name = useAssistantName();
  const toast = useToast();
  const { data, error, refresh } = useApi(api.aktivitaet);
  const undo = async (id: string, summary: string) => {
    try {
      await api.rueckgaengig(id);
      toast(`Rückgängig gemacht: ${summary}`);
      bumpData();
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Ging nicht");
    }
  };
  if (error)
    return (
      <p className="note warnbox" role="alert">
        {error}
      </p>
    );
  if (data && data.length === 0)
    return (
      <p className="meta" style={{ margin: 0 }}>
        {name} hat noch nichts getan.
      </p>
    );
  return (
    <div className="card glass">
      {(data ?? []).map((a) => (
        <div key={a.id} className="row static">
          <span className="grow">
            <span className={`ell${a.undoneAt ? " done" : ""}`}>{a.summary}</span>
            <span className="meta ell">
              {when(a.createdAt)}
              {a.approval === "bestaetigt" ? " · bestätigt" : ""}
            </span>
          </span>
          {a.undoneAt ? (
            <span className="meta">rückgängig</span>
          ) : a.undoable ? (
            <button className="undo" type="button" onClick={() => void undo(a.id, a.summary)}>
              Rückgängig
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// ---------- Name ----------

function Name() {
  const toast = useToast();
  const settings = useApi(api.einstellungen);
  const [value, setValue] = useState("");
  useEffect(() => {
    if (settings.data?.assistant) setValue(settings.data.assistant.name);
  }, [settings.data]);
  const save = async () => {
    const a = settings.data?.assistant;
    const name = value.trim();
    if (!a || !name || name === a.name) return;
    try {
      await api.einstellungenSpeichern({ assistant: { name, tone: a.tone } });
      bumpData();
      toast(`Sie heißt jetzt ${name}.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      style={{ display: "flex", flexDirection: "column", gap: 8 }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="meta">Name der Assistentin</span>
        <input
          className="inp"
          value={value}
          maxLength={20}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => void save()}
        />
      </label>
      <p className="meta" style={{ margin: 0 }}>
        Der Name erscheint im Chat und in Benachrichtigungen.
      </p>
    </form>
  );
}

function SubPage() {
  const { seite } = useParams<{ seite: string }>();
  const name = useAssistantName();
  const page = ICH_PAGES.find((p) => p.key === seite);
  if (!page)
    return <Placeholder title="Nicht gefunden" back="/ich" text="Diese Seite gibt es nicht." />;
  const body =
    seite === "freigaben" ? (
      <Freigaben />
    ) : seite === "aktivitaet" ? (
      <Aktivitaet />
    ) : seite === "name" ? (
      <Name />
    ) : seite === "google" ? (
      <Google />
    ) : seite === "nachrichten" ? (
      <NachrichtenEinstellungen />
    ) : seite === "benachrichtigungen" ? (
      <Benachrichtigungen />
    ) : seite === "verbrauch" ? (
      <Verbrauch />
    ) : seite === "gedaechtnis" ? (
      <Gedaechtnis />
    ) : seite === "gespraeche" ? (
      <Gespraeche />
    ) : seite === "system" ? (
      <System />
    ) : seite === "dokumente" ? (
      <DokumenteEinstellungen />
    ) : seite === "teilen" ? (
      <Teilen />
    ) : seite === "anzeige" ? (
      <Anzeige />
    ) : seite === "postfaecher" ? (
      <Postfaecher />
    ) : null;
  if (!body) return <Placeholder title={page.title(name)} back="/ich" icon="person" />;
  return (
    <>
      <TopBar title={page.title(name)} back="/ich" long />
      {body}
    </>
  );
}

/** „Ich“: Einstellungen und Verwaltung */
export function Ich() {
  const { seite } = useParams<{ seite?: string }>();
  return seite ? <SubPage /> : <Overview />;
}
