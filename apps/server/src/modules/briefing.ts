import type { BriefingData, Todo } from "@cockpit/shared";
import { daysBetween, todayIn } from "../lib/time.js";
import type { Services } from "../services.js";
import { findOverlaps } from "./events.js";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Fakten für das Tagesbriefing und regelbasierte Hinweise (ohne Modell). */
export function buildBriefing(
  services: Services,
  timeZone: string,
  now = new Date(),
): Omit<BriefingData, "paragraph"> {
  const t = services.today();
  const date = todayIn(timeZone, now);
  const hints: string[] = [];

  for (const todo of t.overdue.slice(0, 3)) {
    const days = daysBetween(todo.dueDate as string, date);
    hints.push(`„${todo.title}“ ist seit ${plural(days, "Tag", "Tagen")} überfällig.`);
  }
  for (const [a, b] of findOverlaps(t.eventsToday).slice(0, 2)) {
    hints.push(
      `„${a.title}“ (${a.startTime}) und „${b.title}“ (${b.startTime}) überschneiden sich.`,
    );
  }
  for (const todo of t.dueToday.filter((x) => x.priority >= 2)) {
    hints.push(`„${todo.title}“ ist heute fällig und wichtig.`);
  }
  const tomorrow = t.eventsUpcoming.find((e) => daysBetween(date, e.date) === 1 && !e.allDay);
  if (tomorrow && hints.length < 4) {
    hints.push(`Morgen: „${tomorrow.title}“ um ${tomorrow.startTime}.`);
  }
  for (const todo of t.upcoming) {
    if (hints.length >= 4) break;
    if (daysBetween(date, todo.dueDate as string) <= 2) {
      hints.push(
        `„${todo.title}“ ist ${daysBetween(date, todo.dueDate as string) === 1 ? "morgen" : "übermorgen"} fällig.`,
      );
    }
  }
  if (t.shoppingOpen >= 8) hints.push(`Auf der Einkaufsliste stehen ${t.shoppingOpen} Artikel.`);

  const fallback = [
    t.eventsToday.length > 0
      ? `Heute ${t.eventsToday.length === 1 ? "steht" : "stehen"} ${plural(t.eventsToday.length, "Termin", "Termine")} an.`
      : "",
    t.dueToday.length > 0
      ? `Heute ${t.dueToday.length === 1 ? "ist" : "sind"} ${plural(t.dueToday.length, "Todo", "Todos")} fällig.`
      : "Heute ist nichts fällig.",
    t.overdue.length > 0 ? `${plural(t.overdue.length, "Todo ist", "Todos sind")} überfällig.` : "",
    t.shoppingOpen > 0
      ? `Auf der Einkaufsliste ${t.shoppingOpen === 1 ? "steht" : "stehen"} ${plural(t.shoppingOpen, "Artikel", "Artikel")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    date,
    stats: {
      dueToday: t.dueToday.length,
      overdue: t.overdue.length,
      upcoming: t.upcoming.length,
      shoppingOpen: t.shoppingOpen,
      events: t.eventsToday.length,
    },
    events: t.eventsToday,
    eventsUpcoming: t.eventsUpcoming,
    overdue: t.overdue,
    dueToday: t.dueToday,
    upcoming: t.upcoming,
    auffaellig: hints.slice(0, 4),
    fallback,
  };
}

const titles = (todos: Todo[]) => todos.map((x) => x.title);

/** Die Fakten, die das Modell zu sehen bekommt (nur Titel und Zahlen). */
export function briefingFacts(b: Omit<BriefingData, "paragraph">) {
  return {
    datum: b.date,
    ueberfaellig: b.overdue.map((x) => ({ titel: x.title, faelligSeit: x.dueDate })),
    heuteFaellig: titles(b.dueToday),
    demnaechst: b.upcoming.map((x) => ({ titel: x.title, faellig: x.dueDate })),
    termineHeute: b.events.map((e) => ({
      titel: e.title,
      von: e.startTime ?? "ganztägig",
      bis: e.endTime,
      ort: e.location,
    })),
    termineDemnaechst: b.eventsUpcoming.map((e) => ({
      titel: e.title,
      datum: e.date,
      von: e.startTime,
    })),
    einkaufOffen: b.stats.shoppingOpen,
    hinweise: b.auffaellig,
  };
}
