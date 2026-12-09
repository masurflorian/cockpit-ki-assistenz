import type { HomeData, HomeNow, HomeTimelineItem } from "@cockpit/shared";
import { addDays, todayIn } from "../lib/time.js";
import type { ContractService } from "./contracts.js";
import type { CookbookService } from "./cookbook.js";
import type { EventService } from "./events.js";
import type { MailProposalService } from "./mail-proposals.js";
import type { MailService } from "./mails.js";
import type { NewsService } from "./news.js";
import type { ShoppingService } from "./shopping.js";
import type { TodoService } from "./todos.js";

const MAX_NOW = 4;
/** Vertragsfristen gelten ab so vielen Tagen vorher als „aktuell“ */
const DEADLINE_DAYS = 30;
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export interface HomeDeps {
  timeZone: string;
  events: EventService;
  cookbook: CookbookService;
  todos: TodoService;
  shopping: ShoppingService;
  mails: MailService;
  proposals: MailProposalService;
  contracts: ContractService;
  news: NewsService;
}

/** Fristen der nächsten Zeit (nur laufende Verträge), nächste zuerst */
function deadlines(d: HomeDeps, today: string) {
  const until = addDays(today, DEADLINE_DAYS);
  return d.contracts
    .list()
    .filter((c) => c.cancelBy && c.cancelBy >= today && c.cancelBy <= until)
    .sort((a, b) => (a.cancelBy ?? "").localeCompare(b.cancelBy ?? ""));
}

/** Alles für die Startseite: Zeitleiste des Tages, drei Kacheln, „Aktuell“ und Schlagzeilen. */
export function buildHome(d: HomeDeps, day?: string): HomeData {
  const today = todayIn(d.timeZone);
  const date = day ?? today;

  const timeline: HomeTimelineItem[] = [
    ...d.events.list(date, date).map((e) => ({
      id: `e-${e.eventId}`,
      kind: "termin" as const,
      label: e.allDay || !e.startTime ? "ganztägig" : e.startTime,
      sort: e.allDay || !e.startTime ? "00:00" : e.startTime,
      title: e.title,
      sub: e.location,
      href: `/termin/${e.eventId}`,
    })),
    ...d.cookbook.meals(date, date).map((m) => ({
      id: `m-${m.id}`,
      kind: "essen" as const,
      label: "Abend",
      sort: "18:00",
      title: m.dish,
      sub: null,
      href: m.recipeId ? `/rezept/${m.recipeId}` : null,
      cooked: m.cooked,
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  const due = deadlines(d, today);
  const important = d.mails
    .list({ limit: 50 })
    .filter((m) => m.important && !m.read)
    .slice(0, 2);
  const proposals = d.proposals.open().slice(0, 2);

  const aktuell: HomeNow[] = [
    ...proposals.map((p) => ({ kind: "vorschlag" as const, proposal: p })),
    ...due.slice(0, 2).map((c) => ({
      kind: "frist" as const,
      id: c.id,
      title: c.title?.trim() || c.provider,
      text: `Kündigung bis ${dm(c.cancelBy ?? "")}`,
      href: `/vertrag/${c.id}`,
    })),
    ...important.map((m) => ({
      kind: "mail" as const,
      id: m.id,
      title: m.subject,
      text: m.reason ?? m.summary ?? "Wichtige neue Mail",
      href: `/mail/${m.id}`,
    })),
  ].slice(0, MAX_NOW);

  return {
    date,
    today,
    timeline,
    tiles: {
      buero: { unread: d.mails.unreadCount(), deadlines: due.length },
      essen: { open: d.shopping.openCount() },
      listen: { open: d.todos.list({ limit: 500 }).length },
    },
    aktuell,
    news: d.news.headlines(),
  };
}
