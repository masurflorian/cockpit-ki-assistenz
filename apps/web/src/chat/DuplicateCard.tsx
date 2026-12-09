import type { Document } from "@cockpit/shared";
import { useState } from "react";
import { useLocation } from "wouter";
import { api, type Duplicate } from "../api";

const fmtDay = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");

/**
 * Hinweis „Gibt es schon“: Dieselbe Datei wurde schon abgelegt. Tom entscheidet: das vorhandene öffnen,
 * trotzdem ablegen oder den neuen Upload verwerfen. Nichts wird still verworfen.
 */
export function DuplicateCard({
  dup,
  onKept,
  onDone,
}: {
  dup: Duplicate;
  /** Nach „Trotzdem ablegen“ mit dem neuen Dokument */
  onKept: (doc: Document) => void;
  /** Karte schließen (nach jeder Wahl) */
  onDone: () => void;
}) {
  const [, setLocation] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const keep = async () => {
    setBusy(true);
    setError("");
    try {
      const doc = await api.dokumentHochladen(dup.files, true);
      onKept(doc);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ablegen hat nicht geklappt.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dup-card" role="alert">
      <p>
        Gibt es schon als „{dup.of.name}“ (abgelegt am {fmtDay(dup.of.createdAt)}).
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn btn2"
          onClick={() => {
            setLocation(`/dokumente?id=${encodeURIComponent(dup.of.id)}`);
            onDone();
          }}
        >
          Öffnen
        </button>
        <button type="button" className="btn" disabled={busy} onClick={keep}>
          Trotzdem ablegen
        </button>
        <button type="button" className="btn btn2" disabled={busy} onClick={onDone}>
          Verwerfen
        </button>
      </div>
      {error ? <p className="note warnbox">{error}</p> : null}
    </div>
  );
}
