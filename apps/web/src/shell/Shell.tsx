import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { api, useApi } from "../api";
import { useAssistantName } from "../context";
import { Icon, Line } from "../icons";
import { TOPICS, type TopicKey } from "./topics";

/** Kopfzeile: links „Ich“ (oder Zurück auf Unterseiten), Titel mittig, rechts eine Aktion oder Leerraum */
export function TopBar({
  title,
  back,
  action,
  long,
}: {
  title: ReactNode;
  /** Zurück statt „Ich“: Ziel oder Funktion */
  back?: string | (() => void);
  action?: ReactNode;
  /** Langer Name (Detailseite): kleiner und einzeilig mit … */
  long?: boolean;
}) {
  const [, go] = useLocation();
  return (
    <div className="topbar">
      {back ? (
        <button
          className="mebtn"
          type="button"
          aria-label="Zurück"
          onClick={() => (typeof back === "string" ? go(back) : back())}
        >
          <Line name="back" />
        </button>
      ) : (
        <Link className="mebtn" href="/ich" aria-label="Ich: Einstellungen und Verwaltung">
          <Icon name="person" />
        </Link>
      )}
      <h1 className={`h1 title${long ? " t2" : ""}`}>{title}</h1>
      {action ?? <span className="ghost" />}
    </div>
  );
}

/** Suche als Aktion rechts in der Kopfzeile */
export function SearchAction() {
  return (
    <Link className="mebtn" href="/suche" aria-label="Suche">
      <Line name="search" />
    </Link>
  );
}

/** Fuß: Chat-Leiste über dem Dock */
export function Foot({
  current,
  recording,
  onOpenChat,
  onPlus,
  onMic,
  plusOpen,
}: {
  current: TopicKey | null;
  recording: boolean;
  onOpenChat: () => void;
  onPlus: () => void;
  onMic: () => void;
  plusOpen: boolean;
}) {
  const name = useAssistantName();
  const counts = useApi(api.zaehler).data;
  return (
    <div className="foot">
      <div className="bar glass">
        <span className="av" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <button className={`barin${recording ? " rec" : ""}`} type="button" onClick={onOpenChat}>
          {recording ? "Aufnahme läuft · nochmal tippen" : `An ${name} …`}
        </button>
        <button
          className="ib"
          type="button"
          aria-label="Hinzufügen"
          aria-haspopup="menu"
          aria-expanded={plusOpen}
          onClick={onPlus}
        >
          <Line name="plus" />
        </button>
        <button
          className={`ib mic${recording ? " rec" : ""}`}
          type="button"
          aria-label={recording ? "Aufnahme beenden und senden" : "Sprachnachricht"}
          onClick={onMic}
        >
          <Line name={recording ? "stop" : "mic"} />
        </button>
      </div>
      <nav className="dock glass" aria-label="Themen">
        {TOPICS.map((t) => {
          const cur = current === t.key;
          const badge = counts?.[t.key as keyof typeof counts] ?? 0;
          return (
            <Link
              key={t.key}
              href={t.path}
              className={`d${t.key === "home" ? " big" : ""}${cur ? " cur" : ""}`}
              aria-current={cur ? "page" : undefined}
              aria-label={badge > 0 ? `${t.label}, ${badge} offen` : t.label}
            >
              <Icon name={t.icon} />
              {badge > 0 && (
                <span className="badge" aria-hidden="true">
                  {badge}
                </span>
              )}
              <span className="dl" aria-hidden="true">
                {t.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Desktop: Seitenleiste mit „Ich“, den fünf Themen (mit Zählern) und der Suche (⌘K) */
export function SideNav({ current }: { current: TopicKey | null }) {
  const name = useAssistantName();
  const counts = useApi(api.zaehler).data;
  const [, go] = useLocation();
  return (
    <nav className="side" aria-label="Themen">
      <Link className="side-me" href="/ich" aria-label="Ich: Einstellungen und Verwaltung">
        <span className="av" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <span style={{ display: "flex", flexDirection: "column" }}>
          <strong style={{ fontSize: "calc(15px * var(--text-scale))" }}>Ich</strong>
          <span className="meta" style={{ fontSize: "calc(12px * var(--text-scale))" }}>
            Einstellungen
          </span>
        </span>
      </Link>
      {TOPICS.map((t) => {
        const cur = current === t.key;
        const badge = counts?.[t.key as keyof typeof counts] ?? 0;
        return (
          <Link
            key={t.key}
            href={t.path}
            className={`nav${cur ? " cur" : ""}`}
            aria-current={cur ? "page" : undefined}
          >
            <Icon name={t.icon} />
            <span>{t.label}</span>
            {badge > 0 && (
              <span className="nb">
                {badge}
                <span className="sr"> offen</span>
              </span>
            )}
          </Link>
        );
      })}
      <label className="search">
        <Line name="search" />
        <span className="sr">Suche</span>
        <input placeholder="Suchen  ⌘K" onFocus={() => go("/suche")} data-side-search="" />
      </label>
    </nav>
  );
}
