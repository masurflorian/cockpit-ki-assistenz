import { useContext, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { repeatLabel } from "../../repeat";
import { BottomSheet } from "../../shell/BottomSheet";
import { TopBar } from "../../shell/Shell";
import { longDay } from "../essen/dates";
import { sourceLabel, timeLong } from "./calDates";
import { EventSheet } from "./EventSheet";

/** Termin-Detail (Prototyp): Tag, Titel, Zeit, Ort, Wiederholung, Quelle; besprechen, bearbeiten, löschen */
export function Termin() {
  const { id = "" } = useParams<{ id: string }>();
  const day = new URLSearchParams(useSearch()).get("tag");
  const name = useAssistantName();
  const toast = useToast();
  const [, go] = useLocation();
  const { discuss } = useContext(ChatActionsContext);
  const { data: e, error } = useApi(() => api.termin(id), [id]);
  const [sheet, setSheet] = useState<"edit" | "delete" | null>(null);
  usePageDetail(e ? `Termin „${e.title}“ am ${day ?? e.startDate}` : undefined);

  if (error)
    return (
      <>
        <TopBar title="Termin" back="/kalender" />
        <p className="note warnbox" role="alert">
          {error}
        </p>
      </>
    );
  if (!e) return <TopBar title="Termin" back="/kalender" />;

  const shown = day ?? e.startDate;
  // Google-Termine sind nur lesbar, Vertragsfristen ändert der Vertrag
  const locked =
    e.source === "google"
      ? "Aus einem Google-Kalender, hier nur lesbar."
      : e.source === "vertrag"
        ? "Gehört zu einem Vertrag und wird dort geändert."
        : null;
  const remove = async () => {
    setSheet(null);
    go("/kalender");
    try {
      await api.terminLoeschen(e.id);
      bumpData();
      toast(`„${e.title}“ gelöscht`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Hat nicht geklappt");
    }
  };

  return (
    <>
      <TopBar title="Termin" back={() => history.back()} long />
      <div>
        <span className="meta">{longDay(shown)}</span>
        <h2
          style={{ margin: "4px 0 0", fontSize: "calc(26px * var(--text-scale))", fontWeight: 800 }}
        >
          {e.title}
        </h2>
      </div>
      <div className="card glass">
        <div className="kv">
          <span>Zeit</span>
          <span>{timeLong(e)}</span>
        </div>
        <div className="kv">
          <span>Ort</span>
          <span className="ell">{e.location || "–"}</span>
        </div>
        <div className="kv">
          <span>Wiederholung</span>
          <span>{e.recurrence ? repeatLabel(e.recurrence, e.startDate) : "Einmalig"}</span>
        </div>
        <div className="kv">
          <span>Quelle</span>
          <span>{sourceLabel(e)}</span>
        </div>
      </div>
      {e.notes ? (
        <div className="card glass" style={{ padding: 16 }}>
          <p className="body" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
            {e.notes}
          </p>
        </div>
      ) : null}
      <div className="btns">
        <button
          className="btn btn2"
          type="button"
          onClick={() =>
            discuss?.({ kind: "termin", label: e.title, detail: longDay(shown), ref: e.id })
          }
        >
          Mit {name} besprechen
        </button>
        {locked ? (
          <p className="meta" style={{ margin: 0, textAlign: "center" }}>
            {locked}
          </p>
        ) : (
          <div className="btnrow">
            <button className="btn btn2" type="button" onClick={() => setSheet("edit")}>
              Bearbeiten
            </button>
            <button className="btn btn3" type="button" onClick={() => setSheet("delete")}>
              Löschen
            </button>
          </div>
        )}
      </div>

      {sheet === "edit" ? (
        <EventSheet event={e} date={e.startDate} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === "delete" ? (
        <BottomSheet
          title="Termin löschen?"
          onClose={() => setSheet(null)}
          foot={
            <>
              <button className="btn danger" type="button" onClick={() => void remove()}>
                Löschen
              </button>
              <button className="btn btn2" type="button" onClick={() => setSheet(null)}>
                Abbrechen
              </button>
            </>
          }
        >
          <p className="meta" style={{ margin: 0 }}>
            {e.recurrence
              ? `„${e.title}“ verschwindet mit allen Wiederholungen.`
              : `„${e.title}“ verschwindet aus dem Kalender.`}
          </p>
        </BottomSheet>
      ) : null}
    </>
  );
}
