import type { ContractStatus } from "@cockpit/shared";
import { useContext, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";
import { TopBar } from "../../shell/Shell";
import { contractName, costLabel, deadlineState, noticeLabel, termLabel } from "./contractText";
import { dmy } from "./docFiles";

const today = () => new Date().toLocaleDateString("sv-SE");

/** Vertrag (Prototyp): Fristwarnung, Eckdaten, Kündigungsschreiben, Vertragsdokument */
export function Vertrag() {
  const { id = "" } = useParams<{ id: string }>();
  const [, go] = useLocation();
  const name = useAssistantName();
  const toast = useToast();
  const { discuss } = useContext(ChatActionsContext);
  const contract = useApi(() => api.vertrag(id), [id]);
  const [sheet, setSheet] = useState<"menu" | "delete" | null>(null);
  const c = contract.data;
  usePageDetail(c ? `Vertrag „${contractName(c)}“` : undefined);

  if (contract.error)
    return (
      <>
        <TopBar title="Vertrag" back="/buero/vertraege" />
        <p className="meta">Diesen Vertrag gibt es nicht mehr.</p>
      </>
    );
  if (!c) return <TopBar title="Vertrag" back={() => history.back()} />;

  const label = contractName(c);
  const state = deadlineState(c, today());
  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      bumpData();
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const setStatus = (status: ContractStatus, done: string) => {
    setSheet(null);
    void run(() => api.vertragAendern(c.id, { status }), done);
  };

  return (
    <>
      <TopBar
        title={label}
        back={() => history.back()}
        long
        action={
          <button
            className="mebtn"
            type="button"
            aria-label="Mehr zum Vertrag"
            onClick={() => setSheet("menu")}
          >
            <Line name="more" />
          </button>
        }
      />
      {state?.kind === "verpasst" ? (
        <div className="note warnbox">
          <strong>Kündigungsfrist verpasst</strong>
          <br />
          Die Frist lief am {dmy(c.missedCancelBy ?? "")} ab, der Vertrag hat sich verlängert.
          {c.cancelBy ? ` Nächste Frist: ${dmy(c.cancelBy)}.` : ""}
        </div>
      ) : null}
      {state?.kind === "bald" ? (
        <div className="note warnbox">
          <strong>
            {state.days === 0
              ? "Heute ist der letzte Tag zum Kündigen"
              : `Noch ${state.days} ${state.days === 1 ? "Tag" : "Tage"} bis zur Kündigungsfrist`}
          </strong>
          {c.renewMonths ? (
            <>
              <br />
              Danach verlängert sich der Vertrag um{" "}
              {c.renewMonths === 1 ? "1 Monat" : `${c.renewMonths} Monate`}.
            </>
          ) : null}
        </div>
      ) : null}
      <div className="card glass">
        <div className="kv">
          <span>Kosten</span>
          <span>{costLabel(c) ?? "–"}</span>
        </div>
        <div className="kv">
          <span>Laufzeit</span>
          <span>{termLabel(c)}</span>
        </div>
        <div className="kv">
          <span>Kündigungsfrist</span>
          <span>{noticeLabel(c) ?? "–"}</span>
        </div>
        <div className="kv">
          <span>Spätestens kündigen</span>
          <span className={state?.kind === "bald" ? "warn" : ""}>
            {c.cancelBy ? `${dmy(c.cancelBy)}${c.cancelByComputed ? " (berechnet)" : ""}` : "–"}
          </span>
        </div>
        <div className="kv">
          <span>Vertragsnummer</span>
          <span>{c.contractNumber || "–"}</span>
        </div>
        {c.status !== "laeuft" ? (
          <div className="kv">
            <span>Stand</span>
            <span>{c.status === "gekuendigt" ? "gekündigt" : "beendet"}</span>
          </div>
        ) : null}
      </div>
      {c.notes ? (
        <p className="body" style={{ whiteSpace: "pre-wrap" }}>
          {c.notes}
        </p>
      ) : null}
      <div className="btns">
        {c.status === "laeuft" ? (
          <button className="btn" type="button" onClick={() => go(`/vertrag/${c.id}/kuendigung`)}>
            Kündigung entwerfen
          </button>
        ) : null}
        {state?.kind === "verpasst" && !c.todoId ? (
          <button
            className="btn btn2"
            type="button"
            onClick={() =>
              void run(
                () => api.vertragErinnern(c.id),
                "Todo und Termin für die nächste Frist stehen",
              )
            }
          >
            An die nächste Frist erinnern
          </button>
        ) : null}
        {c.documentId ? (
          <Link className="btn btn2" href={`/dokument/${c.documentId}`}>
            Vertragsdokument ansehen
          </Link>
        ) : null}
        <button
          className="btn btn2"
          type="button"
          onClick={() => discuss?.({ kind: "vertrag", label, ref: c.id })}
        >
          Mit {name} besprechen
        </button>
      </div>

      {sheet === "menu" ? (
        <BottomSheet title={label} onClose={() => setSheet(null)}>
          {c.status === "laeuft" ? (
            <button
              className="row"
              type="button"
              onClick={() => setStatus("gekuendigt", "Steht jetzt auf „gekündigt“")}
            >
              <span className="rowic">
                <Line name="check" />
              </span>
              <span className="grow">Als gekündigt markieren</span>
            </button>
          ) : (
            <button
              className="row"
              type="button"
              onClick={() => setStatus("laeuft", "Läuft wieder")}
            >
              <span className="rowic">
                <Line name="back" />
              </span>
              <span className="grow">Wieder als laufend markieren</span>
            </button>
          )}
          <button className="row" type="button" onClick={() => setSheet("delete")}>
            <span className="rowic">
              <Line name="trash" />
            </span>
            <span className="grow">Vertrag löschen</span>
          </button>
        </BottomSheet>
      ) : null}
      {sheet === "delete" ? (
        <BottomSheet
          title="Vertrag löschen?"
          onClose={() => setSheet(null)}
          foot={
            <>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  setSheet(null);
                  go("/buero/vertraege");
                  void run(() => api.vertragLoeschen(c.id), "Vertrag gelöscht");
                }}
              >
                Löschen
              </button>
              <button className="btn btn2" type="button" onClick={() => setSheet(null)}>
                Abbrechen
              </button>
            </>
          }
        >
          <p className="meta" style={{ margin: 0 }}>
            „{label}“ verschwindet mit seinem Fristen-Todo und Termin. Das Vertragsdokument bleibt
            in der Ablage.
          </p>
        </BottomSheet>
      ) : null}
    </>
  );
}
