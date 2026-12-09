import type { ScanPage } from "./useScanner";

/**
 * Seitenleiste: Miniaturen (52 × 70) mit Nummer, Antippen öffnet die Seite. Sortieren mit den Knöpfen „früher“ und
 * „später“ (Ziehen ist auf dem iPhone unzuverlässig). Gelöschte Seiten bleiben 5 s als „gelöscht · Rückgängig“.
 */
export function PageStrip({
  pages,
  activeId,
  onSelect,
  onMove,
  onRemove,
  onUndo,
}: {
  pages: ScanPage[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onRemove: (id: string) => void;
  onUndo: (id: string) => void;
}) {
  const live = pages.filter((p) => !p.deleted);
  return (
    <ol className="scan-strip" aria-label={`Seiten (${live.length})`}>
      {pages.map((p) => {
        if (p.deleted) {
          return (
            <li key={p.id} className="scan-strip-item scan-strip-deleted">
              <span className="scan-strip-gone">gelöscht</span>
              <button type="button" className="scan-link" onClick={() => onUndo(p.id)}>
                Rückgängig
              </button>
            </li>
          );
        }
        const n = live.indexOf(p) + 1;
        const current = p.id === activeId;
        return (
          <li key={p.id} className={`scan-strip-item${current ? " scan-strip-active" : ""}`}>
            <button
              type="button"
              className="scan-thumb"
              aria-label={`Seite ${n} öffnen`}
              aria-current={current ? "true" : undefined}
              onClick={() => onSelect(p.id)}
            >
              <img src={p.thumb ?? p.preview.url} alt="" />
              <span className="scan-thumb-n">{n}</span>
            </button>
            <div className="scan-thumb-tools">
              <button
                type="button"
                className="scan-mini"
                aria-label={`Seite ${n} früher`}
                disabled={n === 1}
                onClick={() => onMove(p.id, -1)}
              >
                ‹
              </button>
              <button
                type="button"
                className="scan-mini"
                aria-label={`Seite ${n} löschen`}
                onClick={() => onRemove(p.id)}
              >
                ×
              </button>
              <button
                type="button"
                className="scan-mini"
                aria-label={`Seite ${n} später`}
                disabled={n === live.length}
                onClick={() => onMove(p.id, 1)}
              >
                ›
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
