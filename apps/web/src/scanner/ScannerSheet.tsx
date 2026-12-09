import { useEffect, useRef, useState } from "react";
import { uploadDocuments } from "../api";
import { CropEditor } from "./CropEditor";
import { preparePreview, renderPage, renderThumb } from "./capture";
import { PageStrip } from "./PageStrip";
import { MAX_PAGES, type ScannerDeps, type UploadResult, useScanner } from "./useScanner";

/** Im Browser: Canvas für die Bilder, Upload an den Server wie bisher (alle Seiten werden ein PDF) */
export const browserScannerDeps: ScannerDeps = {
  prepare: preparePreview,
  render: renderPage,
  upload: (files) => uploadDocuments(files),
  thumb: renderThumb,
  release: (url) => URL.revokeObjectURL(url),
};

/**
 * Scanner als Vollbild-Blatt, immer dunkel (eigene Kamera-Farben, unabhängig von Hell/Dunkel der App). Fotos kommen
 * aus der System-Kamera oder der Galerie; zuschneiden, drehen, Filter, Seiten ordnen. „Fertig“ rechnet die Seiten
 * in voller Auflösung und legt sie als ein Dokument ab. Auf dem Desktop dient es zum Bearbeiten gewählter Bilder.
 */
export function ScannerSheet({
  onClose,
  onUploaded,
  deps = browserScannerDeps,
}: {
  onClose: () => void;
  onUploaded: (result: UploadResult) => void;
  deps?: ScannerDeps;
}) {
  const s = useScanner(deps);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const busy = s.status !== "bereit";

  const cancel = () => (s.count > 0 ? setConfirm(true) : onClose());
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  useEffect(() => {
    sheet.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const picked = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    void s.add(files);
  };

  const done = async () => {
    const result = await s.finish();
    if (result) {
      onUploaded(result);
      onClose();
    }
  };

  const page = s.active;
  const n = s.count;

  return (
    <div
      className="scan-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Dokument scannen"
      tabIndex={-1}
      ref={sheet}
    >
      <header className="scan-top">
        <button type="button" className="scan-icon" aria-label="Scanner schließen" onClick={cancel}>
          ×
        </button>
        <span className="scan-title">
          {page ? `Seite ${s.activeIndex + 1} von ${n}` : "Dokument scannen"}
        </span>
        {n > 0 ? (
          <button type="button" className="scan-done" disabled={busy} onClick={done}>
            Fertig
          </button>
        ) : (
          <span className="scan-icon" aria-hidden="true" />
        )}
      </header>
      <p className="scan-hint">Dokumente liegen verschlüsselt auf deinem Server</p>

      {confirm ? (
        <div className="scan-confirm" role="alertdialog" aria-label="Verwerfen?">
          <p>
            Verwerfen? {n} {n === 1 ? "Seite geht" : "Seiten gehen"} verloren.
          </p>
          <div className="scan-row">
            <button type="button" className="scan-btn scan-btn-danger" onClick={onClose}>
              Verwerfen
            </button>
            <button type="button" className="scan-btn" onClick={() => setConfirm(false)}>
              Weiter scannen
            </button>
          </div>
        </div>
      ) : null}

      {page ? (
        <>
          <CropEditor
            key={page.id}
            src={page.preview.url}
            width={page.preview.width}
            height={page.preview.height}
            corners={page.corners}
            onChange={(corners) => s.update(page.id, { corners })}
          />
          <div className="scan-tools">
            <button type="button" className="scan-btn" onClick={() => s.rotate(page.id)}>
              Drehen{page.rotation ? ` (${page.rotation * 90}°)` : ""}
            </button>
            <fieldset className="scan-seg">
              <legend className="scan-hidden">Filter</legend>
              {(
                [
                  ["original", "Original"],
                  ["sw", "Schwarzweiß"],
                ] as const
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  className={`scan-seg-btn${page.filter === f ? " scan-seg-on" : ""}`}
                  aria-pressed={page.filter === f}
                  onClick={() => s.update(page.id, { filter: f })}
                >
                  {label}
                </button>
              ))}
            </fieldset>
            {n > 1 ? (
              <button
                type="button"
                className="scan-link"
                onClick={() => s.setFilterAll(page.filter)}
              >
                Für alle Seiten
              </button>
            ) : null}
            <button type="button" className="scan-link" onClick={() => s.reset(page.id)}>
              Zurücksetzen
            </button>
          </div>
          <PageStrip
            pages={s.pages}
            activeId={page.id}
            onSelect={s.setActive}
            onMove={s.move}
            onRemove={s.remove}
            onUndo={s.undo}
          />
        </>
      ) : (
        <div className="scan-empty">
          <p className="scan-empty-text">
            Leg das Blatt auf etwas Dunkles und fotografiere es von oben. Mehrere Seiten werden ein
            Dokument.
          </p>
        </div>
      )}

      <div className="scan-status" aria-live="polite">
        {s.status === "laedt" ? <p>Lädt …</p> : null}
        {s.status === "sendet" ? <p>Wird abgelegt …</p> : null}
        {s.nearLimit ? (
          <p>
            {n} von höchstens {MAX_PAGES} Seiten.
          </p>
        ) : null}
        {s.error ? <p className="scan-error">{s.error}</p> : null}
      </div>

      <footer className="scan-foot">
        <button
          type="button"
          className="scan-btn"
          disabled={busy || s.full}
          onClick={() => camera.current?.click()}
        >
          {n > 0 ? "Seite hinzufügen" : "Seite aufnehmen"}
        </button>
        <button
          type="button"
          className="scan-btn"
          disabled={busy || s.full}
          onClick={() => gallery.current?.click()}
        >
          Aus Galerie
        </button>
        {n > 0 ? (
          <button
            type="button"
            className="scan-btn scan-btn-primary"
            disabled={busy}
            onClick={done}
          >
            {s.failed ? "Erneut" : `Fertig · ${n} ${n === 1 ? "Seite" : "Seiten"}`}
          </button>
        ) : null}
      </footer>

      <input
        ref={camera}
        type="file"
        hidden
        accept="image/*"
        capture="environment"
        aria-label="Seite fotografieren"
        onChange={(e) => picked(e.target)}
      />
      <input
        ref={gallery}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png"
        aria-label="Seiten aus der Galerie wählen"
        onChange={(e) => picked(e.target)}
      />
    </div>
  );
}
