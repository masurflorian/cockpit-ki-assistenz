import { type Document, PRIVATE_AREAS } from "@cockpit/shared";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { api, bumpData } from "../../api";
import { useAssistantName, useToast } from "../../context";
import { AREA_LABEL } from "../../docAreas";
import { BottomSheet } from "../../shell/BottomSheet";

const POLL_MS = 1500;
/** So lange wird höchstens auf den Vorschlag gewartet; danach lässt sich ohne ablegen */
const WAIT_MS = 60_000;

/**
 * Neues Dokument aus Büro › „+“ (Prototyp „isNewDoc“): wartet, bis der Server gelesen hat, zeigt den Vorschlag
 * (Name, Ordner, steuerrelevant) und legt ihn auf „Ablegen“ so ab. Ändern lässt sich alles danach im Detail.
 */
export function NewDocSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const [, go] = useLocation();
  const name = useAssistantName();
  const toast = useToast();
  const [doc, setDoc] = useState<Document | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const d = await api.dokument(id);
        if (!alive) return;
        setDoc(d);
        if (d.readStatus === "neu" || d.readStatus === "liest") {
          if (Date.now() - started > WAIT_MS) setTimedOut(true);
          timer = setTimeout(tick, POLL_MS);
        }
      } catch {
        if (alive) timer = setTimeout(tick, POLL_MS);
      }
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);

  const reading = !doc || doc.readStatus === "neu" || doc.readStatus === "liest";
  const s = doc?.suggestion ?? null;
  const area = s?.area ?? doc?.area ?? "sonstiges";
  const tax = s?.taxRelevant ?? doc?.taxRelevant ?? false;
  const pages = doc ? (doc.pageCount === 1 ? "1 Seite" : `${doc.pageCount} Seiten`) : "";
  const status = !doc
    ? "Wird hochgeladen …"
    : reading
      ? `${pages} · wird gelesen …`
      : doc.readStatus === "fehler"
        ? `${pages} · Lesen hat nicht geklappt`
        : `${pages} · Text gelesen`;

  const file = async () => {
    if (!doc) return;
    setBusy(true);
    try {
      if (s)
        await api.dokumentAendern(doc.id, {
          name: s.name,
          category: s.category,
          area,
          taxRelevant: tax,
          dismissSuggestion: true,
        });
      bumpData();
      toast(`Abgelegt in Dokumente › ${AREA_LABEL[area]}`);
      onDone();
      go(`/dokument/${doc.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    setBusy(true);
    try {
      await api.dokumentLoeschen(id);
      bumpData();
      toast("Nicht abgelegt");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      title="Neues Dokument"
      onClose={onDone}
      foot={
        <>
          <button
            className="btn"
            type="button"
            disabled={busy || !doc || (reading && !timedOut)}
            onClick={() => void file()}
          >
            {reading && !timedOut ? "Liest …" : "Ablegen"}
          </button>
          <button className="btn btn2" type="button" disabled={busy} onClick={() => void discard()}>
            Nicht ablegen
          </button>
        </>
      }
    >
      <div className="form" style={{ gap: 12 }}>
        <div className="paper" style={{ height: 120 }} aria-hidden="true">
          <span style={{ width: "45%" }} />
          <span style={{ width: "30%", marginBottom: 8 }} />
          <span />
          <span style={{ width: "90%" }} />
          <span style={{ width: "70%" }} />
        </div>
        <span className="meta" role="status">
          {status}
        </span>
        <div
          className="note glass"
          style={{ display: "flex", flexDirection: "column", gap: 2, padding: "6px 16px" }}
        >
          <div className="kv">
            <span>Name</span>
            <span style={{ fontSize: "calc(14px * var(--text-scale))", overflowWrap: "anywhere" }}>
              {s?.name ?? doc?.name ?? "…"}
            </span>
          </div>
          <div className="kv">
            <span>Ordner</span>
            <span>
              {AREA_LABEL[area]}
              {PRIVATE_AREAS.includes(area) ? " (privat)" : ""}
            </span>
          </div>
          <div className="kv">
            <span>Steuerrelevant</span>
            <span>{tax ? "ja" : "nein"}</span>
          </div>
        </div>
        <p className="meta" style={{ margin: 0 }}>
          {s
            ? `Vorschlag von ${name} aus dem Dokumentanfang. Ändern kannst du alles nach dem Ablegen.`
            : reading
              ? `${name} liest den Anfang und schlägt Name und Ordner vor.`
              : "Kein Vorschlag. Name und Ordner kannst du nach dem Ablegen ändern."}
        </p>
      </div>
    </BottomSheet>
  );
}
