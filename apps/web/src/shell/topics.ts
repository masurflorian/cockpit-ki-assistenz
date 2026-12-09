import type { FilledName } from "../icons";

/** Die fünf Themen im Dock, in dieser Reihenfolge (auch fürs Wischen) */
export const TOPICS = [
  { key: "buero", label: "Büro", title: "Büro", icon: "buero", path: "/buero" },
  { key: "kalender", label: "Kalender", title: "Kalender", icon: "kalender", path: "/kalender" },
  { key: "home", label: "Home", title: "Heute", icon: "home", path: "/" },
  { key: "essen", label: "Essen", title: "Essen & Einkaufen", icon: "essen", path: "/essen" },
  { key: "listen", label: "Listen", title: "Listen", icon: "listen", path: "/listen" },
] as const satisfies readonly {
  key: string;
  label: string;
  title: string;
  icon: FilledName;
  path: string;
}[];

export type TopicKey = (typeof TOPICS)[number]["key"];

/** Zu welchem Thema gehört eine Adresse? null = Unterseite (Detail, Suche, Ich) */
export function topicOf(path: string): TopicKey | null {
  if (path === "/") return "home";
  const first = path.split("/")[1] ?? "";
  return (TOPICS.find((t) => t.key === first)?.key as TopicKey | undefined) ?? null;
}

/** Nachbarthema beim Wischen: dir = 1 (nach links gewischt → rechts daneben) oder -1 */
export function neighbour(key: TopicKey, dir: 1 | -1): TopicKey | null {
  const i = TOPICS.findIndex((t) => t.key === key);
  return (TOPICS[i + dir]?.key as TopicKey | undefined) ?? null;
}
