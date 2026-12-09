import { addDays, todayIn } from "../lib/time.js";
import type { Services } from "../services.js";

export interface SearchHit {
  id: string;
  title: string;
  /** Wo es steht (Thema, Datum, Bereich) */
  where: string;
  /** Seite in der App */
  path: string;
}

export interface SearchGroup {
  key: string;
  label: string;
  hits: SearchHit[];
}

/** Höchstens so viele Treffer je Thema */
const PER_GROUP = 6;

const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/**
 * Suche über alles, nach Thema gruppiert. Ohne Suchbegriff: „Zuletzt und bald“ (nächste Termine, fällige
 * Todos, zuletzt abgelegte Dokumente). Private Dokumente findet man nur über den Namen, nie über den Inhalt.
 */
export function searchAll(s: Services, q: string, now = new Date()): SearchGroup[] {
  const needle = q.trim().toLocaleLowerCase("de");
  const has = (...texts: (string | null | undefined)[]) =>
    texts.some((t) => (t ?? "").toLocaleLowerCase("de").includes(needle));
  const today = todayIn(s.timeZone, now);
  const groups: SearchGroup[] = [];
  const push = (key: string, label: string, hits: SearchHit[]) => {
    if (hits.length > 0) groups.push({ key, label, hits: hits.slice(0, PER_GROUP) });
  };

  if (!needle) {
    const seen = new Set<string>();
    push(
      "termine",
      "Bald",
      s.events
        .list(today, addDays(today, 7))
        .filter((e) => !seen.has(e.eventId) && seen.add(e.eventId))
        .map((e) => ({
          id: e.eventId,
          title: e.title,
          where: `Kalender · ${dm(e.date)}${e.startTime ? ` ${e.startTime}` : ""}`,
          path: `/termin/${e.eventId}`,
        })),
    );
    push(
      "todos",
      "Fällig",
      s.todos
        .list({ limit: 50 })
        .filter((t) => t.dueDate && t.dueDate <= addDays(today, 7))
        .map((t) => ({
          id: t.id,
          title: t.title,
          where: `Todo · fällig ${dm(t.dueDate as string)}`,
          path: "/listen",
        })),
    );
    push(
      "dokumente",
      "Zuletzt abgelegt",
      s.documents
        .list()
        .slice(0, 3)
        .map((d) => ({ id: d.id, title: d.name, where: "Dokument", path: `/dokument/${d.id}` })),
    );
    return groups;
  }

  // Termine: ein Treffer je Termin (Wiederholungen zusammengefasst), vom letzten Monat bis in ein Jahr
  const seen = new Set<string>();
  push(
    "termine",
    "Termine",
    s.events
      .list(addDays(today, -30), addDays(today, 365))
      .filter((e) => has(e.title, e.location) && !seen.has(e.eventId) && seen.add(e.eventId))
      .map((e) => ({
        id: e.eventId,
        title: e.title,
        where: `Kalender · ${dm(e.date)}${e.recurring ? " · wiederholt" : ""}`,
        path: `/termin/${e.eventId}`,
      })),
  );
  push(
    "todos",
    "Todos",
    s.todos
      .list({ limit: 500 })
      .filter((t) => has(t.title, t.notes))
      .map((t) => ({
        id: t.id,
        title: t.title,
        where: t.dueDate ? `Todo · fällig ${dm(t.dueDate)}` : "Todo",
        path: "/listen",
      })),
  );
  const lists = s.lists.all();
  push("listen", "Listen", [
    ...lists
      .filter((l) => has(l.name))
      .map((l) => ({ id: l.id, title: l.name, where: "Liste", path: `/liste/${l.id}` })),
    ...lists.flatMap((l) =>
      s.lists
        .items(l.id)
        .filter((i) => has(i.text))
        .map((i) => ({ id: i.id, title: i.text, where: `In „${l.name}“`, path: `/liste/${l.id}` })),
    ),
  ]);
  push(
    "notizen",
    "Notizen",
    s.notes
      .all()
      .filter((n) => has(n.title, n.body))
      .map((n) => ({ id: n.id, title: n.title, where: "Notiz", path: `/notiz/${n.id}` })),
  );
  push(
    "rezepte",
    "Rezepte",
    s.cookbook
      .recipes()
      .filter((r) => has(r.name, r.ingredients))
      .map((r) => ({
        id: r.id,
        title: r.name,
        where: ["Rezept", r.kind].filter(Boolean).join(" · "),
        path: `/rezept/${r.id}`,
      })),
  );
  push(
    "einkauf",
    "Einkauf",
    s.shopping
      .list(now)
      .filter((i) => has(i.name))
      .map((i) => ({
        id: i.id,
        title: i.name,
        where: i.checkedAt ? "Einkauf · erledigt" : "Einkauf",
        path: "/essen/einkauf",
      })),
  );
  push(
    "dokumente",
    "Dokumente",
    s.documents
      .list({ q })
      .filter((d) => has(d.name) || !s.documents.isPrivate(d.id))
      .map((d) => ({ id: d.id, title: d.name, where: "Dokument", path: `/dokument/${d.id}` })),
  );
  push(
    "vertraege",
    "Verträge",
    s.contracts
      .list()
      .filter((c) => has(c.provider, c.title))
      .map((c) => ({
        id: c.id,
        title: c.title ? `${c.provider} · ${c.title}` : c.provider,
        where: c.cancelBy ? `Vertrag · kündigen bis ${dm(c.cancelBy)}` : "Vertrag",
        path: `/vertrag/${c.id}`,
      })),
  );
  push(
    "gedaechtnis",
    "Gedächtnis",
    s.knowledge
      .list()
      .filter((n) => has(n.title, n.topic))
      .map((n) => ({
        id: n.slug,
        title: n.title,
        where: `Gedächtnis · ${n.topic}`,
        path: `/ich/gedaechtnis/${encodeURIComponent(n.slug)}`,
      })),
  );
  return groups;
}
