import { useContext, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { api, bumpData, type Note, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";
import { TopBar } from "../../shell/Shell";

const SAVE_DELAY = 800;

/** Notiz (Entscheidung 2026-11-18: direkt bearbeitbar, speichert von selbst) */
export function Notiz() {
  const { id = "" } = useParams<{ id: string }>();
  const { data, error } = useApi(() => api.notiz(id), [id]);
  if (error)
    return (
      <>
        <TopBar title="Notiz" back="/listen/notizen" />
        <p className="note warnbox" role="alert">
          {error}
        </p>
      </>
    );
  if (!data) return <TopBar title="Notiz" back="/listen/notizen" />;
  return <NoteEditor key={data.id} note={data} />;
}

function NoteEditor({ note }: { note: Note }) {
  const name = useAssistantName();
  const toast = useToast();
  const [, go] = useLocation();
  const isNew = new URLSearchParams(useSearch()).has("neu");
  const { discuss } = useContext(ChatActionsContext);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [state, setState] = useState<"" | "ungespeichert" | "gespeichert">("");
  const [sheet, setSheet] = useState<"menu" | "delete" | null>(null);
  const saved = useRef({ title: note.title, body: note.body });
  const timer = useRef<number | undefined>(undefined);
  const titleRef = useRef<HTMLInputElement>(null);
  usePageDetail(`Notiz „${title}“`);

  // Neue Notiz: Titel markiert, damit man gleich lostippen kann
  useEffect(() => {
    if (isNew) titleRef.current?.select();
  }, [isNew]);

  const save = async () => {
    window.clearTimeout(timer.current);
    const next = { title: title.trim() || saved.current.title, body };
    if (next.title === saved.current.title && next.body === saved.current.body) return;
    try {
      await api.notizAendern(note.id, next);
      saved.current = next;
      setState("gespeichert");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };
  // Speichern kurz nach dem Tippen und beim Verlassen der Seite
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (title === saved.current.title && body === saved.current.body) return;
    setState("ungespeichert");
    timer.current = window.setTimeout(() => void saveRef.current(), SAVE_DELAY);
    return () => window.clearTimeout(timer.current);
  }, [title, body]);
  useEffect(
    () => () => {
      void saveRef.current().then(bumpData);
    },
    [],
  );

  const remove = async () => {
    setSheet(null);
    window.clearTimeout(timer.current);
    saved.current = { title, body }; // nichts mehr speichern
    try {
      await api.notizLoeschen(note.id);
      bumpData();
      toast(`„${title}“ gelöscht`);
      go("/listen/notizen");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  return (
    <>
      <TopBar
        title="Notiz"
        back={() => history.back()}
        long
        action={
          <button
            className="mebtn"
            type="button"
            aria-label="Mehr zur Notiz"
            onClick={() => setSheet("menu")}
          >
            <Line name="more" />
          </button>
        }
      />
      <label>
        <span className="sr">Titel</span>
        <input
          ref={titleRef}
          className="notetitle"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void save()}
        />
      </label>
      <div className="card glass" style={{ padding: 16 }}>
        <label>
          <span className="sr">Text</span>
          <textarea
            className="notebody"
            value={body}
            placeholder="Text …"
            onChange={(e) => setBody(e.target.value)}
            onBlur={() => void save()}
          />
        </label>
      </div>
      <p
        className="meta"
        style={{ margin: 0, textAlign: "center", minHeight: 18 }}
        aria-live="polite"
      >
        {state === "gespeichert" ? "gespeichert" : state === "ungespeichert" ? "…" : ""}
      </p>
      <button
        className="btn btn2"
        type="button"
        onClick={() => discuss?.({ kind: "notiz", label: title, ref: note.id })}
      >
        Mit {name} besprechen
      </button>

      {sheet === "menu" ? (
        <BottomSheet title={title} onClose={() => setSheet(null)}>
          <button className="row" type="button" onClick={() => setSheet("delete")}>
            <span className="rowic">
              <Line name="trash" />
            </span>
            <span className="grow">Notiz löschen</span>
          </button>
        </BottomSheet>
      ) : null}
      {sheet === "delete" ? (
        <BottomSheet
          title="Notiz löschen?"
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
            „{title}“ verschwindet ganz.
          </p>
        </BottomSheet>
      ) : null}
    </>
  );
}
