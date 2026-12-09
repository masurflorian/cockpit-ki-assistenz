import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { api, useApi } from "../../api";
import { useAssistantName } from "../../context";
import { Icon, Line } from "../../icons";
import { TopBar } from "../../shell/Shell";
import {
  docCount,
  docDate,
  folderOf,
  inFolder,
  nameParts,
  type SortMode,
  sortDocs,
} from "./docFiles";
import { FileRow, FileTile } from "./files";

// Sortierung und Ansicht merken (nur Bequemlichkeit, darf fehlen)
const SORT_KEY = "cockpit.dokumente.sortierung";
const VIEW_KEY = "cockpit.dokumente.ansicht";
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ohne Speicher gilt es nur für diese Sitzung
  }
};

const GRID = "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z";
const LIST = "M4 5h16v2.5H4zM4 10.75h16v2.5H4zM4 16.5h16V19H4z";

/** Ordner der Ablage (Prototyp „bereich“): Filter Jahr und Absender, Sortierung, Liste oder Raster */
export function Ordner() {
  const { ordner = "" } = useParams<{ ordner: string }>();
  const [, go] = useLocation();
  const name = useAssistantName();
  const folder = folderOf(ordner);
  const all = useApi(() => api.dokumente());
  const [year, setYear] = useState("alle");
  const [from, setFrom] = useState("alle");
  const [sort, setSortState] = useState<SortMode>(read(SORT_KEY) === "name" ? "name" : "datum");
  const [grid, setGridState] = useState(read(VIEW_KEY) === "raster");

  if (!folder)
    return (
      <>
        <TopBar title="Dokumente" back="/buero/dokumente" />
        <p className="meta">Diesen Ordner gibt es nicht.</p>
      </>
    );

  const inside = sortDocs(
    (all.data ?? []).filter((d) => inFolder(folder.key, d)),
    sort,
  );
  const years = [...new Set(inside.map((d) => docDate(d).slice(0, 4)))].sort().reverse();
  const senderOf = (d: (typeof inside)[number]) => nameParts(d.name)?.sender ?? null;
  const senders = [...new Set(inside.map(senderOf).filter((s): s is string => !!s))].sort((a, b) =>
    a.localeCompare(b, "de"),
  );
  const rows = inside.filter(
    (d) =>
      (year === "alle" || docDate(d).startsWith(year)) && (from === "alle" || senderOf(d) === from),
  );

  const chip = (label: string, on: boolean, pick: () => void) => (
    <button
      key={label}
      className={`fchip${on ? " on" : ""}`}
      type="button"
      aria-pressed={on}
      onClick={pick}
    >
      {label}
    </button>
  );

  return (
    <>
      <TopBar title={folder.label} back={() => history.back()} long />
      <div className="crumb">
        <button type="button" className="crumbbtn" onClick={() => go("/buero/dokumente")}>
          <Icon name="folder" />
          Dokumente
        </button>
        <span className="meta">›</span>
        <span>{folder.label}</span>
      </div>
      {folder.priv ? (
        <div className="note glass">
          Privater Bereich: {name} sieht hier nur die Namen und liest nie den Inhalt.
        </div>
      ) : null}
      {folder.smart ? (
        <p className="meta" style={{ margin: "0 4px" }}>
          {folder.smart}
        </p>
      ) : null}
      {years.length > 1 ? (
        <div className="fchips">
          {chip("Alle Jahre", year === "alle", () => setYear("alle"))}
          {years.map((y) => chip(y, year === y, () => setYear(y)))}
        </div>
      ) : null}
      {senders.length > 1 ? (
        <div className="fchips">
          {chip("Alle Absender", from === "alle", () => setFrom("alle"))}
          {senders.map((s) => chip(s, from === s, () => setFrom(s)))}
        </div>
      ) : null}
      <div className="ftool">
        <span className="meta">{all.data ? docCount(rows.length) : ""}</span>
        <button
          className="toolbtn"
          type="button"
          aria-label={`Sortiert nach ${sort === "name" ? "Name" : "Datum"}, wechseln`}
          onClick={() => {
            const next = sort === "name" ? "datum" : "name";
            setSortState(next);
            write(SORT_KEY, next);
          }}
        >
          <Line name="sort" />
          {sort === "name" ? "Name" : "Datum"}
        </button>
        <button
          className="toolbtn"
          type="button"
          aria-label={grid ? "Als Liste anzeigen" : "Als Raster anzeigen"}
          onClick={() => {
            setGridState(!grid);
            write(VIEW_KEY, grid ? "liste" : "raster");
          }}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d={grid ? LIST : GRID} />
          </svg>
        </button>
      </div>
      {all.data && rows.length === 0 ? (
        <p className="meta" style={{ textAlign: "center", padding: "20px 0", margin: 0 }}>
          {inside.length === 0 ? "Hier liegt noch nichts." : "Nichts gefunden. Filter lockern?"}
        </p>
      ) : null}
      {rows.length > 0 && grid ? (
        <div className="fgrid">
          {rows.map((d) => (
            <FileTile key={d.id} doc={d} />
          ))}
        </div>
      ) : null}
      {rows.length > 0 && !grid ? (
        <div className="card glass">
          {rows.map((d) => (
            <FileRow
              key={d.id}
              doc={d}
              withArea={!!folder.smart}
              showTax={folder.key !== "steuer"}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}
