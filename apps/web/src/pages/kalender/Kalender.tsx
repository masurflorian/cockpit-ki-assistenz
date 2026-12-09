import type { EventOccurrence } from "@cockpit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { api, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { Line } from "../../icons";
import { useDesktop } from "../../shell/desktop";
import { TopBar } from "../../shell/Shell";
import { useSwipe } from "../../shell/swipe";
import { addDays, longDay } from "../essen/dates";
import {
  byDay,
  dayHead,
  lastDay,
  MONTHS,
  monthCells,
  monthOf,
  monthTitle,
  shiftMonth,
  timeLabel,
} from "./calDates";
import { EventSheet } from "./EventSheet";

const today = () => new Date().toLocaleDateString("sv-SE");
const AGENDA_DAYS = 30;
// Zuletzt gewählte Ansicht (nur Bequemlichkeit, darf fehlen)
const MODE_KEY = "cockpit.kalender.ansicht";
const readMode = (): "monat" | "agenda" => {
  try {
    return localStorage.getItem(MODE_KEY) === "agenda" ? "agenda" : "monat";
  } catch {
    return "monat";
  }
};

const occPath = (o: EventOccurrence) => `/termin/${o.eventId}?tag=${o.date}`;

/** Eine Terminzeile (Agenda, Tages-Popover, Tagesliste am Desktop) */
function EventRow({ o }: { o: EventOccurrence }) {
  const attach = useAttachProps();
  return (
    <Link
      href={occPath(o)}
      className="row"
      {...attach({
        kind: "termin",
        label: o.title,
        detail: `${longDay(o.date)}${o.allDay ? "" : `, ${o.startTime}`}`,
        ref: o.eventId,
      })}
    >
      <span className="time">{timeLabel(o)}</span>
      <span className="grow ell">{o.title}</span>
      {o.location ? (
        <span className="meta ell" style={{ flex: "none", maxWidth: "40%" }}>
          {o.location}
        </span>
      ) : null}
    </Link>
  );
}

/** Thema Kalender (Prototyp): Monat mit Punkten und Tages-Popover, Agenda, Wischen blättert Monate */
export function Kalender() {
  const desktop = useDesktop();
  const day0 = today();
  const [ym, setYm] = useState(monthOf(day0));
  const [mode, setModeState] = useState(readMode);
  const [picked, setPicked] = useState<string | null>(null);
  const [create, setCreate] = useState<string | null>(null);
  const month = useApi(() => api.termine(`${ym}-01`, lastDay(ym)), [ym]);
  const agenda = useApi(
    () =>
      mode === "agenda" ? api.termine(day0, addDays(day0, AGENDA_DAYS - 1)) : Promise.resolve([]),
    [mode, day0],
  );
  const setMode = (m: "monat" | "agenda") => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // ohne Speicher bleibt es bei dieser Sitzung
    }
  };

  const swipeRef = useRef<HTMLDivElement>(null);
  const onSwipe = useCallback((dir: 1 | -1) => {
    setYm((m) => shiftMonth(m, dir));
    setPicked(null);
  }, []);
  useSwipe(swipeRef, onSwipe, true);

  // Desktop: Tagesliste neben dem Raster, standardmäßig heute bzw. der 1. des Monats
  const selected = picked ?? (monthOf(day0) === ym ? day0 : `${ym}-01`);
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      // Offenes Sheet oder Dialog: Pfeile gehören dorthin, nicht zum Monat dahinter
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      if (e.key === "ArrowLeft") onSwipe(-1);
      if (e.key === "ArrowRight") onSwipe(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop, onSwipe]);

  useEffect(() => {
    if (!picked || desktop) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPicked(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, desktop]);

  const days = byDay(month.data ?? []);
  const cells = monthCells(ym);
  const monthName = MONTHS[Number(ym.slice(5, 7)) - 1] ?? "";
  const nav = (
    <div className="monthnav">
      <button
        className="arrow"
        type="button"
        aria-label="Voriger Monat"
        disabled={mode === "agenda"}
        onClick={() => onSwipe(-1)}
      >
        <Line name="back" />
      </button>
      <div className="seg">
        <button
          className={`segb${mode === "monat" ? " on" : ""}`}
          type="button"
          aria-pressed={mode === "monat"}
          onClick={() => setMode("monat")}
        >
          Monat
        </button>
        <button
          className={`segb${mode === "agenda" ? " on" : ""}`}
          type="button"
          aria-pressed={mode === "agenda"}
          onClick={() => setMode("agenda")}
        >
          Agenda
        </button>
      </div>
      <button
        className="arrow"
        type="button"
        aria-label="Nächster Monat"
        disabled={mode === "agenda"}
        onClick={() => onSwipe(1)}
      >
        <Line name="forward" />
      </button>
    </div>
  );

  const agendaGroups: [string, EventOccurrence[]][] = [];
  const agendaDays = byDay(agenda.data ?? []);
  for (let n = 0; n < AGENDA_DAYS; n++) {
    const iso = addDays(day0, n);
    const list = agendaDays.get(iso);
    if (list?.length) agendaGroups.push([iso, list]);
  }
  const popList = picked ? (days.get(picked) ?? []) : [];

  return (
    <>
      <TopBar
        title={mode === "agenda" ? "Kalender" : monthTitle(ym, day0)}
        action={
          <button
            className="mebtn"
            type="button"
            aria-label="Neuer Termin"
            onClick={() => setCreate(picked ?? (monthOf(day0) === ym ? day0 : `${ym}-01`))}
          >
            <Line name="plus" />
          </button>
        }
      />
      {nav}
      {mode === "monat" ? (
        <div ref={swipeRef} data-noswipe style={{ touchAction: "pan-y" }}>
          <div className="card glass" style={{ padding: desktop ? 14 : "10px 8px" }}>
            <div className="wk">
              {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="mg">
              {cells.map(({ key, iso }) => {
                if (!iso) return <span key={key} className="blank" />;
                const list = days.get(iso) ?? [];
                const n = Number(iso.slice(8));
                const aria = `${n}. ${monthName}${list.length ? `, ${list.length} ${list.length === 1 ? "Termin" : "Termine"}` : ""}`;
                const cls = `${iso === day0 ? " today" : ""}${(desktop ? selected : picked) === iso ? " sel" : ""}`;
                return desktop ? (
                  <button
                    key={iso}
                    className={`cell${cls}`}
                    type="button"
                    aria-label={aria}
                    onClick={() => setPicked(iso)}
                  >
                    <span className="dn">{n}</span>
                    {list.slice(0, 3).map((o) => (
                      <span
                        key={`${o.eventId}-${o.date}`}
                        className={`ev${o.source === "vertrag" ? " dl" : ""}`}
                      >
                        {o.allDay ? o.title : `${o.startTime} ${o.title}`}
                      </span>
                    ))}
                    {list.length > 3 ? <span className="meta">+{list.length - 3}</span> : null}
                  </button>
                ) : (
                  <button
                    key={iso}
                    className={`day${cls}`}
                    type="button"
                    aria-label={aria}
                    onClick={() => setPicked(iso)}
                  >
                    {n}
                    {list.length ? <span className="dot" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
          {desktop ? (
            <>
              <p className="cap">{longDay(selected)}</p>
              <div className="card glass">
                {(days.get(selected) ?? []).map((o) => (
                  <EventRow key={`${o.eventId}-${o.date}`} o={o} />
                ))}
                {(days.get(selected) ?? []).length === 0 ? (
                  <p className="meta" style={{ margin: "16px 0" }}>
                    Nichts geplant. Verdächtig ruhig.
                  </p>
                ) : null}
              </div>
            </>
          ) : (
            <p className="meta" style={{ margin: "12px 0 0", textAlign: "center" }}>
              Tag antippen: Termine auf einen Blick.
            </p>
          )}
        </div>
      ) : (
        <>
          {agendaGroups.map(([iso, list]) => (
            <div key={iso}>
              <p className="cap">{dayHead(iso, day0)}</p>
              <div className="card glass">
                {list.map((o) => (
                  <EventRow key={`${o.eventId}-${o.date}`} o={o} />
                ))}
              </div>
            </div>
          ))}
          {agenda.data && agendaGroups.length === 0 ? (
            <p className="meta" style={{ textAlign: "center" }}>
              In den nächsten {AGENDA_DAYS} Tagen steht nichts an.
            </p>
          ) : null}
        </>
      )}

      {picked && !desktop
        ? createPortal(
            <>
              <button
                className="scrim"
                type="button"
                tabIndex={-1}
                aria-label="Schließen"
                onClick={() => setPicked(null)}
              />
              <div className="pop" role="dialog" aria-label={longDay(picked)}>
                <div className="pophead">
                  <strong style={{ fontSize: "calc(17px * var(--text-scale))" }}>
                    {longDay(picked)}
                  </strong>
                  <span className="meta">
                    {popList.length === 1 ? "1 Termin" : `${popList.length} Termine`}
                  </span>
                </div>
                {popList.map((o) => (
                  <EventRow key={`${o.eventId}-${o.date}`} o={o} />
                ))}
                {popList.length === 0 ? (
                  <p className="meta" style={{ margin: "6px 0 2px" }}>
                    Nichts geplant. Verdächtig ruhig.
                  </p>
                ) : null}
                <div className="btnrow">
                  <button
                    className="popbtn"
                    type="button"
                    onClick={() => {
                      setCreate(picked);
                      setPicked(null);
                    }}
                  >
                    + Termin
                  </button>
                </div>
              </div>
            </>,
            document.getElementById("overlays") ?? document.body,
          )
        : null}

      {create ? <EventSheet date={create} onClose={() => setCreate(null)} /> : null}
    </>
  );
}
