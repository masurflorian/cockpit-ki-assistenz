/** Symbole aus dem Prototyp „Nachtglas“: gefüllte für Themen und Zeilen, Linien für Aktionen (DESIGN.md). */

/** Gefüllte Symbole (24er-Raster, fill="currentColor") */
export const FILLED = {
  person:
    "M12 3.5a4.25 4.25 0 1 1 0 8.5 4.25 4.25 0 0 1 0-8.5zM4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5v.5H4z",
  buero:
    "M9 3.5h6a1.5 1.5 0 0 1 1.5 1.5v2H19a2 2 0 0 1 2 2v3.5h-7v-1h-4v1H3V9a2 2 0 0 1 2-2h2.5V5A1.5 1.5 0 0 1 9 3.5zM9.5 5.5V7h5V5.5zM3 14h7v1.5h4V14h7v4.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  kalender:
    "M7 2.5h2V5h6V2.5h2V5h2a2 2 0 0 1 2 2v3H3V7a2 2 0 0 1 2-2h2zM3 11.5h18V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM14 14v3.5h3.5V14z",
  home: "M12 3.2l9 7.6V20a1.5 1.5 0 0 1-1.5 1.5H15v-6.5H9v6.5H4.5A1.5 1.5 0 0 1 3 20v-9.2z",
  essen:
    "M10.7 3.2l1.6 1-2.7 4.3h4.8l-2.7-4.3 1.6-1 3.3 5.3H21l-2.3 10.6a2 2 0 0 1-2 1.6H7.3a2 2 0 0 1-2-1.6L3 8.5h4.4zM8.5 12v5.5h1.8V12zm5.2 0v5.5h1.8V12z",
  listen:
    "M5 3.5h3A1.5 1.5 0 0 1 9.5 5v3A1.5 1.5 0 0 1 8 9.5H5A1.5 1.5 0 0 1 3.5 8V5A1.5 1.5 0 0 1 5 3.5zM5 14.5h3A1.5 1.5 0 0 1 9.5 16v3A1.5 1.5 0 0 1 8 20.5H5A1.5 1.5 0 0 1 3.5 19v-3A1.5 1.5 0 0 1 5 14.5zM12 5.5h8.5v2.2H12zM12 16.3h8.5v2.2H12zM12 10.9h8.5v2.2H12z",
  woche:
    "M5 4h14a2 2 0 0 1 2 2v3H3V6a2 2 0 0 1 2-2zM3 10.5h5.5V21H5a2 2 0 0 1-2-2zM10 10.5h11V19a2 2 0 0 1-2 2h-9z",
  rezepte:
    "M3 5c3.2-1.2 5.8-1 8.2.8V20c-2.4-1.6-5-1.8-8.2-.8zM12.8 5.8C15.2 4 17.8 3.8 21 5v14.2c-3.2-1-5.8-.8-8.2.8z",
  doc: "M6.5 2.5h7.5l5 5v13a1 1 0 0 1-1 1h-11.5a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1zM13.5 3.5V8h4.5z",
  mail: "M3 5.5h18a1 1 0 0 1 1 1V18a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18V6.5a1 1 0 0 1 1-1zM4 7.5v.4l8 5.2 8-5.2v-.4z",
  vertrag:
    "M6 2.5h12A1.5 1.5 0 0 1 19.5 4v16a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5zM8 7v1.8h8V7zm0 4v1.8h8V11zm0 4v1.8h5V15z",
  lock: "M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V8a3 3 0 0 0-6 0z",
  folder: "M3 5.5h7l2 2.5h9V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19z",
} as const;

/** Linien-Symbole: Pfad und Strichstärke */
export const LINE = {
  search: { d: "M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.2-4.2", w: 2 },
  back: { d: "M15 6l-6 6 6 6", w: 2 },
  forward: { d: "M9 6l6 6-6 6", w: 2 },
  close: { d: "M6 6l12 12M18 6L6 18", w: 2 },
  plus: { d: "M12 5v14M5 12h14", w: 1.8 },
  mic: {
    d: "M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v3",
    w: 1.8,
  },
  stop: { d: "M8 8h8v8H8z", w: 1.8 },
  send: { d: "M12 19V5M6 11l6-6 6 6", w: 2.2 },
  history: { d: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2", w: 1.8 },
  new: { d: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", w: 2 },
  collapse: { d: "M6 9l6 6 6-6", w: 2 },
  check: { d: "M5 12l5 5 9-10", w: 2.2 },
  minus: { d: "M5 12h14", w: 2.2 },
  trash: { d: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", w: 1.8 },
  download: { d: "M12 4v11M7 10l5 5 5-5M5 20h14", w: 2 },
  sort: { d: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4", w: 1.8 },
  file: { d: "M6 3h9l4 4v14H6zM15 3v4h4", w: 1.8 },
  folderLine: { d: "M3 6h7l2 3h9v10H3z", w: 1.8 },
  gallery: { d: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4", w: 1.8 },
  camera: { d: "M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z", w: 1.8 },
  scan: { d: "M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M7 12h10", w: 1.8 },
  shield: { d: "M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z", w: 1.8 },
  undoArrow: { d: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3", w: 1.8 },
  bulb: { d: "M9 17h6M10 20h4M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11z", w: 1.8 },
  bell: { d: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4", w: 1.8 },
  chart: { d: "M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3", w: 1.8 },
  inbox: { d: "M3 6.5h18v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM3 7l9 6 9-6", w: 1.8 },
  google: { d: "M4 12a8 8 0 1 1 2.3 5.7M20 12h-8", w: 1.8 },
  chat: { d: "M4 5h16v11H9l-5 4z", w: 1.8 },
  up: { d: "M6 15l6-6 6 6", w: 2 },
  chevron: { d: "M9 6l6 6-6 6", w: 2 },
  edit: { d: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4", w: 1.8 },
  bookmark: { d: "M7 4h10v16l-5-4-5 4z", w: 1.8 },
  more: { d: "M5 12h.01M12 12h.01M19 12h.01", w: 3.2 },
} as const;

export type FilledName = keyof typeof FILLED;
export type LineName = keyof typeof LINE;

/** Gefülltes Symbol; Größe kommt aus dem CSS der umgebenden Klasse */
export function Icon({ name, className }: { name: FilledName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      aria-hidden="true"
      className={className}
    >
      <path d={FILLED[name]} />
    </svg>
  );
}

/** Linien-Symbol mit runden Enden */
export function Line({ name, className }: { name: LineName; className?: string }) {
  const { d, w } = LINE[name];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}
