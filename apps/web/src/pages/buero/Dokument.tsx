import { type DocumentArea, PRIVATE_AREAS } from "@cockpit/shared";
import { useContext, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { AREA_LABEL, CATEGORY_LABEL } from "../../docAreas";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";
import { PickSheet } from "../../shell/PickSheet";
import { TopBar } from "../../shell/Shell";
import { dmy, FOLDERS, isPrivate, nameParts } from "./docFiles";
import { NameSheet } from "./NameSheet";

const reading = (s: string) => s === "neu" || s === "liest";

/** Dokument (Prototyp): Vorschau, Bereich, Schalter steuerrelevant/privat, Herunterladen, besprechen */
export function Dokument() {
  const { id = "" } = useParams<{ id: string }>();
  const [, go] = useLocation();
  const name = useAssistantName();
  const toast = useToast();
  const { discuss } = useContext(ChatActionsContext);
  const docRes = useApi(() => api.dokument(id), [id]);
  const [sheet, setSheet] = useState<"menu" | "area" | "name" | "delete" | null>(null);
  const d = docRes.data;
  usePageDetail(d ? `Dokument „${d.name}“` : undefined);

  // Solange der Server liest: alle 2 s nachsehen
  const busy = d ? reading(d.readStatus) : false;
  const refresh = docRes.refresh;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [busy, refresh]);

  if (docRes.error)
    return (
      <>
        <TopBar title="Dokument" back="/buero/dokumente" />
        <p className="meta">Dieses Dokument gibt es nicht mehr.</p>
      </>
    );
  if (!d) return <TopBar title="Dokument" back={() => history.back()} />;

  const areaPrivate = PRIVATE_AREAS.includes(d.area);
  const priv = isPrivate(d);
  const parts = nameParts(d.name);
  const fileUrl = `/api/dokumente/${d.id}/datei`;
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      bumpData();
      if (done) toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const close = () => setSheet(null);

  return (
    <>
      <TopBar
        title="Dokument"
        back={() => history.back()}
        action={
          <button
            className="mebtn"
            type="button"
            aria-label="Mehr zum Dokument"
            onClick={() => setSheet("menu")}
          >
            <Line name="more" />
          </button>
        }
      />
      <a className="paper" href={fileUrl} target="_blank" rel="noreferrer" aria-label="PDF öffnen">
        <span style={{ width: "45%" }} />
        <span style={{ width: "30%", marginBottom: 14 }} />
        <span />
        <span style={{ width: "92%" }} />
        <span style={{ width: "96%" }} />
        <span style={{ width: "70%" }} />
        <span style={{ width: "88%", marginTop: 10 }} />
        <span style={{ width: "60%" }} />
      </a>
      <strong
        style={{
          fontSize: "calc(18px * var(--text-scale))",
          lineHeight: 1.3,
          overflowWrap: "anywhere",
        }}
      >
        {d.name}
      </strong>
      {busy ? (
        <p className="meta" style={{ margin: 0 }}>
          Wird gelesen …
        </p>
      ) : null}
      {d.readStatus === "fehler" ? (
        <div className="note warnbox" role="alert">
          Lesen hat nicht geklappt{d.readError ? `: ${d.readError}` : "."}
          <div className="btnrow" style={{ marginTop: 10 }}>
            <button
              className="btn btn2"
              type="button"
              onClick={() => void run(() => api.dokumentNeuLesen(d.id), "Wird neu gelesen")}
            >
              Neu lesen
            </button>
          </div>
        </div>
      ) : null}
      {d.suggestion ? (
        <div className="note glass" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="meta">Namensvorschlag</span>
          <strong style={{ overflowWrap: "anywhere" }}>{d.suggestion.name}</strong>
          <div className="btnrow">
            <button className="btn" type="button" onClick={() => setSheet("name")}>
              Prüfen
            </button>
            <button
              className="btn btn2"
              type="button"
              onClick={() =>
                void run(() => api.dokumentAendern(d.id, { dismissSuggestion: true }), "Verworfen")
              }
            >
              Verwerfen
            </button>
          </div>
        </div>
      ) : null}
      <div className="card glass">
        <div className="kv">
          <span>Bereich</span>
          <button className="kvbtn" type="button" onClick={() => setSheet("area")}>
            {AREA_LABEL[d.area]} ›
          </button>
        </div>
        <div className="kv">
          <span>Art</span>
          <span>{parts?.art ?? CATEGORY_LABEL[d.category]}</span>
        </div>
        <div className="kv">
          <span>Absender</span>
          <span className="ell">{parts?.sender ?? "–"}</span>
        </div>
        <div className="kv">
          <span>Seiten · abgelegt</span>
          <span>
            {d.pageCount} S. · {dmy(d.createdAt.slice(0, 10))}
          </span>
        </div>
        <div className="kv">
          <span>Steuerrelevant</span>
          <button
            className={`sw${d.taxRelevant ? " on" : ""}`}
            type="button"
            role="switch"
            aria-checked={d.taxRelevant}
            aria-label="Steuerrelevant"
            onClick={() =>
              void run(() => api.dokumentAendern(d.id, { taxRelevant: !d.taxRelevant }))
            }
          >
            <span className="swt" />
          </button>
        </div>
        <div className="kv">
          <span>Privat</span>
          <button
            className={`sw${priv ? " on" : ""}`}
            type="button"
            role="switch"
            aria-checked={priv}
            aria-label="Privat"
            onClick={() =>
              areaPrivate
                ? toast("Der ganze Bereich ist privat")
                : void run(() => api.dokumentAendern(d.id, { private: !d.private }))
            }
          >
            <span className="swt" />
          </button>
        </div>
      </div>
      {priv ? (
        <div className="note glass">
          {areaPrivate
            ? `Der Bereich ${AREA_LABEL[d.area]} ist privat: ${name} sieht nur den Namen und liest den Inhalt nie.`
            : `Privat: ${name} sieht nur den Namen und liest den Inhalt nie.`}
        </div>
      ) : null}
      <div className="btns">
        <a className="btn" href={fileUrl} download={`${d.name}.pdf`}>
          <Line name="download" />
          Herunterladen
        </a>
        <button
          className="btn btn2"
          type="button"
          disabled={priv}
          onClick={() =>
            discuss?.({
              kind: "dokument",
              label: d.name,
              detail: dmy(d.createdAt.slice(0, 10)),
              ref: d.id,
            })
          }
        >
          Mit {name} besprechen
        </button>
      </div>

      {sheet === "area" ? (
        <PickSheet
          title="Bereich wählen"
          options={FOLDERS.filter((f) => !f.smart).map((f) => ({
            key: f.key,
            label: f.label,
            sub: f.priv ? "privat" : undefined,
            on: d.area === f.key,
          }))}
          onPick={(key) => {
            close();
            void run(
              () => api.dokumentAendern(d.id, { area: key as DocumentArea }),
              `Liegt jetzt in ${AREA_LABEL[key as DocumentArea]}`,
            );
          }}
          onClose={close}
        />
      ) : null}
      {sheet === "name" ? <NameSheet doc={d} onClose={close} /> : null}
      {sheet === "menu" ? (
        <BottomSheet title={d.name} onClose={close}>
          <button className="row" type="button" onClick={() => setSheet("name")}>
            <span className="rowic">
              <Line name="edit" />
            </span>
            <span className="grow">Umbenennen</span>
          </button>
          <button
            className="row"
            type="button"
            disabled={busy}
            onClick={() => {
              close();
              void run(() => api.dokumentNeuLesen(d.id), "Wird neu gelesen");
            }}
          >
            <span className="rowic">
              <Line name="history" />
            </span>
            <span className="grow">Neu lesen</span>
          </button>
          <button className="row" type="button" onClick={() => setSheet("delete")}>
            <span className="rowic">
              <Line name="trash" />
            </span>
            <span className="grow">Dokument löschen</span>
          </button>
        </BottomSheet>
      ) : null}
      {sheet === "delete" ? (
        <BottomSheet
          title="Dokument löschen?"
          onClose={close}
          foot={
            <>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  close();
                  go("/buero/dokumente");
                  void run(() => api.dokumentLoeschen(d.id), "Dokument gelöscht");
                }}
              >
                Löschen
              </button>
              <button className="btn btn2" type="button" onClick={close}>
                Abbrechen
              </button>
            </>
          }
        >
          <p className="meta" style={{ margin: 0 }}>
            „{d.name}“ verschwindet aus der Ablage.
          </p>
        </BottomSheet>
      ) : null}
    </>
  );
}
