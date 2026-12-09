import { useLocation } from "wouter";
import { type FilledName, Icon } from "../icons";
import type { TopicKey } from "./topics";

/** Reiter der Themen mit Unterbereichen (Reihenfolge = Wischen) */
export const TABS: Partial<Record<TopicKey, { key: string; label: string; icon?: FilledName }[]>> =
  {
    buero: [
      { key: "dokumente", label: "Dokumente" },
      { key: "mails", label: "Mails" },
      { key: "vertraege", label: "Verträge" },
      { key: "finanzen", label: "Finanzen" },
    ],
    essen: [
      { key: "einkauf", label: "Einkauf", icon: "essen" },
      { key: "woche", label: "Woche", icon: "woche" },
      { key: "rezepte", label: "Rezepte", icon: "rezepte" },
    ],
    listen: [
      { key: "todos", label: "Todos" },
      { key: "notizen", label: "Notizen" },
      { key: "eigene", label: "Listen" },
    ],
  };

export const tabOf = (path: string, topic: TopicKey) => {
  const tabs = TABS[topic];
  if (!tabs) return null;
  const seg = path.split("/")[2];
  return tabs.find((t) => t.key === seg)?.key ?? tabs[0]?.key ?? null;
};

export function Tabs({ topic }: { topic: TopicKey }) {
  const [path, go] = useLocation();
  const tabs = TABS[topic] ?? [];
  const cur = tabOf(path, topic);
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={cur === t.key}
          className={`tab${cur === t.key ? " on" : ""}`}
          onClick={() => go(`/${topic}/${t.key}`)}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.label}
        </button>
      ))}
    </div>
  );
}
