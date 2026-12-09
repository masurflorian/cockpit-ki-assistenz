import { useContext, useState } from "react";
import { useLocation, useParams } from "wouter";
import { api, bumpData, type ListEntry, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";
import { TopBar } from "../../shell/Shell";

type Sheet =
  | { kind: "menu" }
  | { kind: "rename" }
  | { kind: "delete" }
  | { kind: "item"; item: ListEntry };

/** Listen-Detail (Prototyp + Entscheidung 2026-11-18): Eingabe, offene Einträge, Erledigt zugeklappt, Menü ⋯ */
export function Liste() {
  const { id = "" } = useParams<{ id: string }>();
  const name = useAssistantName();
  const toast = useToast();
  const [, go] = useLocation();
  const { discuss } = useContext(ChatActionsContext);
  const { data, error } = useApi(() => api.liste(id), [id]);
  const [text, setText] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [draft, setDraft] = useState("");
  usePageDetail(data ? `Liste „${data.list.name}“` : undefined);

  if (error)
    return (
      <>
        <TopBar title="Liste" back="/listen/eigene" />
        <p className="note warnbox" role="alert">
          {error}
        </p>
      </>
    );
  if (!data) return <TopBar title="Liste" back="/listen/eigene" />;

  const { list, items } = data;
  const open = items.filter((i) => !i.doneAt);
  const done = items.filter((i) => i.doneAt);
  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      bumpData();
      if (msg) toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const close = () => setSheet(null);
  const check = (i: ListEntry) => (
    <button
      className="chkhit"
      type="button"
      aria-label={`${i.text}${i.doneAt ? " wieder offen" : " abhaken"}`}
      onClick={() => void run(() => api.eintragAendern(i.id, { erledigt: !i.doneAt }))}
    >
      <span className={`chk${i.doneAt ? " on" : ""}`}>
        {i.doneAt ? <Line name="check" /> : null}
      </span>
    </button>
  );
  const editItem = (i: ListEntry) => {
    setDraft(i.text);
    setSheet({ kind: "item", item: i });
  };

  return (
    <>
      <TopBar
        title={list.name}
        back={() => history.back()}
        long
        action={
          <button
            className="mebtn"
            type="button"
            aria-label="Mehr zur Liste"
            onClick={() => setSheet({ kind: "menu" })}
          >
            <Line name="more" />
          </button>
        }
      />
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          setText("");
          void run(() => api.eintragAnlegen(list.id, t));
        }}
      >
        <label style={{ flex: 1, display: "flex", minWidth: 0 }}>
          <span className="sr">Neuer Eintrag</span>
          <input
            className="inp"
            placeholder="Neuer Eintrag …"
            value={text}
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="done"
          />
        </label>
        <button className="addb" type="submit" aria-label="Eintrag hinzufügen">
          <Line name="plus" />
        </button>
      </form>

      {open.length > 0 ? (
        <div className="card glass">
          {open.map((i) => (
            <div key={i.id} className="row static">
              {check(i)}
              <button className="rowbtn" type="button" onClick={() => editItem(i)}>
                <span className="ell">{i.text}</span>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="meta" style={{ textAlign: "center", padding: "8px 0", margin: 0 }}>
          {done.length ? "Alles abgehakt." : "Noch leer."}
        </p>
      )}

      {done.length > 0 ? (
        <div className="card glass">
          <button
            className="fold"
            type="button"
            aria-expanded={showDone}
            onClick={() => setShowDone((s) => !s)}
          >
            Erledigt ({done.length})
            <Line name={showDone ? "up" : "collapse"} />
          </button>
          {showDone
            ? done.map((i) => (
                <div key={i.id} className="row static">
                  {check(i)}
                  <button className="rowbtn" type="button" onClick={() => editItem(i)}>
                    <span className="ell done">{i.text}</span>
                  </button>
                </div>
              ))
            : null}
        </div>
      ) : null}

      <button
        className="btn btn2"
        type="button"
        onClick={() => discuss?.({ kind: "liste", label: list.name, ref: list.id })}
      >
        Mit {name} besprechen
      </button>

      {sheet?.kind === "menu" ? (
        <BottomSheet title={list.name} onClose={close}>
          <button
            className="row"
            type="button"
            onClick={() => {
              setDraft(list.name);
              setSheet({ kind: "rename" });
            }}
          >
            <span className="rowic">
              <Line name="edit" />
            </span>
            <span className="grow">Umbenennen</span>
          </button>
          <button
            className="row"
            type="button"
            disabled={done.length === 0}
            onClick={() => {
              close();
              void run(
                () => api.listeErledigteEntfernen(list.id),
                done.length === 1
                  ? "1 erledigter Eintrag entfernt"
                  : `${done.length} erledigte Einträge entfernt`,
              );
            }}
          >
            <span className="rowic">
              <Line name="check" />
            </span>
            <span className="grow">Erledigte entfernen</span>
          </button>
          <button className="row" type="button" onClick={() => setSheet({ kind: "delete" })}>
            <span className="rowic">
              <Line name="trash" />
            </span>
            <span className="grow">Liste löschen</span>
          </button>
        </BottomSheet>
      ) : null}

      {sheet?.kind === "rename" ? (
        <BottomSheet
          title="Umbenennen"
          onClose={close}
          foot={
            <button
              className="btn"
              type="button"
              disabled={!draft.trim()}
              onClick={() => {
                close();
                void run(() => api.listeUmbenennen(list.id, draft.trim()));
              }}
            >
              Speichern
            </button>
          }
        >
          <label className="flabel">
            <span className="meta">Name</span>
            <input className="inp" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
        </BottomSheet>
      ) : null}

      {sheet?.kind === "delete" ? (
        <BottomSheet
          title="Liste löschen?"
          sub={`${items.length} ${items.length === 1 ? "Eintrag" : "Einträge"}`}
          onClose={close}
          foot={
            <>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  close();
                  // Erst weg von der Seite, sonst lädt sie die gelöschte Liste neu (404)
                  go("/listen/eigene");
                  void run(() => api.listeLoeschen(list.id), `„${list.name}“ gelöscht`);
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
            „{list.name}“ verschwindet mit allen Einträgen.
          </p>
        </BottomSheet>
      ) : null}

      {sheet?.kind === "item" ? (
        <BottomSheet
          title="Eintrag"
          onClose={close}
          foot={
            <>
              <button
                className="btn"
                type="button"
                disabled={!draft.trim()}
                onClick={() => {
                  close();
                  void run(() => api.eintragAendern(sheet.item.id, { text: draft.trim() }));
                }}
              >
                Speichern
              </button>
              <button
                className="btn btn2"
                type="button"
                onClick={() => {
                  close();
                  void run(() => api.eintragLoeschen(sheet.item.id));
                }}
              >
                <Line name="trash" />
                Löschen
              </button>
            </>
          }
        >
          <label className="flabel">
            <span className="meta">Text</span>
            <input className="inp" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
        </BottomSheet>
      ) : null}
    </>
  );
}
