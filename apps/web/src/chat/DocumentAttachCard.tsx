import { useContext, useEffect, useState } from "react";
import { api, useApi } from "../api";
import { ChatActionsContext } from "../context";
import { AREA_LABEL, CATEGORY_LABEL } from "../docAreas";

/**
 * Über der Eingabezeile: Fortschritt beim Lesen eines gerade abgelegten Dokuments und der Vorschlag des
 * lokalen Modells (Name, Kategorie). Verträge legt Frieda auf Ansage an (vertrag_anlegen), nicht diese Karte.
 */
export function DocumentAttachCard({ id }: { id: string }) {
  const { open } = useContext(ChatActionsContext);
  const { data: doc, error, refresh } = useApi(() => api.dokument(id), [id]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const reading = doc ? doc.readStatus === "neu" || doc.readStatus === "liest" : false;

  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [reading, refresh]);

  if (error) return <p className="note warnbox">{error}</p>;
  if (!doc) return null;
  const s = doc.suggestion;

  return (
    <div className="doc-card" aria-live="polite">
      {reading ? (
        <p className="label label-ocker">Ich lese „{doc.name}“ … (lokal auf deinem Server)</p>
      ) : doc.readStatus === "fehler" ? (
        <p className="note warnbox">{doc.readError}</p>
      ) : !s ? (
        <p className="meta">
          „{doc.name}“ ist abgelegt und gelesen. {doc.readError ?? ""}
        </p>
      ) : (
        <>
          <div className="doc-card-head">
            <span className="label label-ocker">{done ? "Übernommen" : "Namensvorschlag"}</span>
            <span className="row-title">{done ? doc.name : s.name}</span>
            <span className="meta">{CATEGORY_LABEL[done ? doc.category : s.category]}</span>
          </div>
          <div className="actions doc-card-actions">
            {done ? null : (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.dokumentAendern(id, { name: s.name, category: s.category });
                    setDone(true);
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Übernehmen
              </button>
            )}
            <button type="button" className="btn btn2" onClick={() => open(`/dokument/${id}`)}>
              Prüfen
            </button>
            <button
              type="button"
              className="btn btn2"
              onClick={async () => {
                await api.dokumentAendern(id, { dismissSuggestion: true });
                await refresh();
              }}
            >
              Verwerfen
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Dokument- und Vertragskarten in Friedas Antworten (Ergebnisse von dokumente_suchen / vertraege_auflisten). */
export function ResultCards({ tool, output }: { tool: string; output: unknown }) {
  const { open } = useContext(ChatActionsContext);
  if (!Array.isArray(output) || output.length === 0) return null;
  if (tool === "dokumente_suchen") {
    return (
      <div className="result-cards">
        {(
          output as {
            id: string;
            name: string;
            bereich: string;
            seiten: number;
            privat: boolean;
          }[]
        )
          .slice(0, 6)
          .map((d) => (
            <button
              type="button"
              key={d.id}
              className="result-card"
              onClick={() => open(`/dokument/${d.id}`)}
            >
              <span className="row-title">{d.name}</span>
              <span className="meta">
                {AREA_LABEL[d.bereich as keyof typeof AREA_LABEL] ?? d.bereich} · {d.seiten} S.
                {d.privat ? " · privat" : ""}
              </span>
            </button>
          ))}
      </div>
    );
  }
  if (tool === "vertraege_auflisten") {
    return (
      <div className="result-cards">
        {(output as { id: string; anbieter: string; kuendigenBis: string | null }[])
          .slice(0, 6)
          .map((c) => (
            <button
              type="button"
              key={c.id}
              className="result-card"
              onClick={() => open(`/vertrag/${c.id}`)}
            >
              <span className="row-title">{c.anbieter}</span>
              <span className="meta">
                {c.kuendigenBis
                  ? `kündigen bis ${c.kuendigenBis.split("-").reverse().join(".")}`
                  : "keine Frist"}
              </span>
            </button>
          ))}
      </div>
    );
  }
  return null;
}
