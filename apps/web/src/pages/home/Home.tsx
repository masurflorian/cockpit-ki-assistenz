import type { HomeNow, HomeTimelineItem } from "@cockpit/shared";
import { useState } from "react";
import { Link } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { useToast } from "../../context";
import { Icon } from "../../icons";
import { MailProposalCard } from "../buero/MailProposalCard";
import { addDays } from "../essen/dates";
import { NewsCard } from "../nachrichten/Nachrichten";

const dayLabel = (date: string, today: string) => {
  if (date === today) return "Heute";
  if (date === addDays(today, 1)) return "Morgen";
  if (date === addDays(today, -1)) return "Gestern";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
};

const nowTime = () =>
  new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

/** Zeitleiste des Tages; am heutigen Tag mit „Jetzt“-Linie, Vergangenes ohne Blase */
function Timeline({ items, isToday }: { items: HomeTimelineItem[]; isToday: boolean }) {
  const toast = useToast();
  const now = nowTime();
  const cook = async (id: string, cooked: boolean) => {
    try {
      await api.essenGekocht(id.replace(/^m-/, ""), cooked);
      bumpData();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const rows: (HomeTimelineItem | "jetzt")[] = [];
  let placed = !isToday;
  for (const it of items) {
    if (!placed && it.sort !== "00:00" && it.sort > now) {
      rows.push("jetzt");
      placed = true;
    }
    rows.push(it);
  }
  if (!placed) rows.push("jetzt");
  if (items.length === 0 && isToday)
    return (
      <p className="meta" style={{ margin: 0 }}>
        Heute steht nichts an.
      </p>
    );
  if (items.length === 0)
    return (
      <p className="meta" style={{ margin: 0 }}>
        An diesem Tag steht nichts an.
      </p>
    );
  return (
    <div className="timeline">
      {rows.map((r) => {
        if (r === "jetzt")
          return (
            <div className="tlnow" key="jetzt">
              <span>JETZT · {now}</span>
            </div>
          );
        const past = isToday && r.sort !== "00:00" && r.sort < now;
        const body = (
          <>
            <strong className="ell">{r.title}</strong>
            {r.sub ? <span className="meta ell">{r.sub}</span> : null}
          </>
        );
        return (
          <div className={`tlrow${past ? " past" : ""}`} key={r.id}>
            <span className="tltime">{r.label}</span>
            <span className="tldot" />
            <div className={`tlbody${past ? "" : " glass"}`}>
              {r.href ? (
                <Link className="grow tllink" href={r.href}>
                  {body}
                </Link>
              ) : (
                <span className="grow">{body}</span>
              )}
              {r.kind === "essen" && !r.cooked ? (
                <button
                  className="btn btn2 tlbtn"
                  type="button"
                  onClick={() => void cook(r.id, true)}
                >
                  Gekocht
                </button>
              ) : null}
              {r.kind === "essen" && r.cooked ? <span className="meta">gekocht ✓</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Now({ item }: { item: HomeNow }) {
  if (item.kind === "vorschlag")
    return (
      <MailProposalCard
        proposal={item.proposal}
        from={`${item.proposal.from} · ${item.proposal.subject}`}
      />
    );
  return (
    <Link className="row glass nowrow" href={item.href}>
      <span className="rowic">
        <Icon name={item.kind === "frist" ? "buero" : "mail"} />
      </span>
      <span className="grow">
        <span className="ell">{item.title}</span>
        <span className="meta ell">{item.text}</span>
      </span>
    </Link>
  );
}

/** Home: Tag mit Zeitleiste, drei Kacheln wie die Zähler im Dock, „Aktuell“ und Schlagzeilen */
export function Home() {
  const [day, setDay] = useState<string | null>(null);
  const home = useApi(() => api.home(day ?? undefined), [day]);
  const h = home.data;
  if (!h) return null;
  const isToday = h.date === h.today;
  const tiles = [
    {
      href: "/buero",
      icon: "buero" as const,
      n: h.tiles.buero.unread,
      label: "neue Mails",
      sub: h.tiles.buero.deadlines ? `${h.tiles.buero.deadlines} Fristen` : null,
    },
    {
      href: "/essen",
      icon: "essen" as const,
      n: h.tiles.essen.open,
      label: "einkaufen",
      sub: null,
    },
    {
      href: "/listen",
      icon: "listen" as const,
      n: h.tiles.listen.open,
      label: "offene Todos",
      sub: null,
    },
  ];
  return (
    <>
      <div className="daynav">
        <button
          className="rbtn"
          type="button"
          aria-label="Vorheriger Tag"
          onClick={() => setDay(addDays(h.date, -1))}
        >
          ‹
        </button>
        <button className="daytitle" type="button" onClick={() => setDay(null)} disabled={isToday}>
          {dayLabel(h.date, h.today)}
        </button>
        <button
          className="rbtn"
          type="button"
          aria-label="Nächster Tag"
          onClick={() => setDay(addDays(h.date, 1))}
        >
          ›
        </button>
      </div>
      <Timeline items={h.timeline} isToday={isToday} />
      <div className="tiles">
        {tiles.map((t) => (
          <Link key={t.href} className="tile glass" href={t.href}>
            <Icon name={t.icon} />
            <strong>{t.n}</strong>
            <span className="meta">{t.label}</span>
            {t.sub ? <span className="meta warn">{t.sub}</span> : null}
          </Link>
        ))}
      </div>
      {h.aktuell.length > 0 ? (
        <>
          <p className="cap">Aktuell</p>
          {h.aktuell.map((a) => (
            <Now key={a.kind === "vorschlag" ? a.proposal.id : `${a.kind}-${a.id}`} item={a} />
          ))}
        </>
      ) : null}
      {h.news.length > 0 ? (
        <>
          <p className="cap" style={{ display: "flex" }}>
            <span className="grow">Nachrichten</span>
            <Link href="/nachrichten" style={{ color: "var(--accent)" }}>
              Alle ›
            </Link>
          </p>
          {h.news.map((n) => (
            <NewsCard key={n.id} item={n} />
          ))}
        </>
      ) : null}
    </>
  );
}
