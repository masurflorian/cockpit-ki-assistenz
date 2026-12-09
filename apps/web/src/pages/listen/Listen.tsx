import type { Todo } from "@cockpit/shared";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { useAssistantName, useToast } from "../../context";
import { Icon, Line } from "../../icons";
import { tabOf } from "../../shell/tabs";
import { TodoSheet } from "./TodoSheet";
import { dueLabel, dueWarn, todoSub } from "./todoText";

const today = () => new Date().toLocaleDateString("sv-SE");
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const localDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE");
const firstLine = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .find(Boolean) ?? "";

/** Thema „Listen“ (Prototyp): Todos, eigene Listen, Notizen */
export function Listen() {
  const name = useAssistantName();
  const toast = useToast();
  const attach = useAttachProps();
  const [path, go] = useLocation();
  const tab = tabOf(path, "listen");
  const day = today();
  const open = useApi(() => api.todos(false));
  const done = useApi(() => api.todos(true));
  const lists = useApi(api.listen);
  const notes = useApi(api.notizen);
  const [text, setText] = useState("");
  const [edit, setEdit] = useState<Todo | null>(null);

  const refresh = async () => {
    await Promise.all([open.refresh(), done.refresh()]);
  };
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      bumpData();
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  // Heute Erledigtes bleibt durchgestrichen stehen (zum Zurücknehmen), älteres verschwindet
  // (beide Abfragen kommen getrennt zurück: ein gerade umgeschaltetes Todo nur einmal zeigen)
  const openIds = new Set((open.data ?? []).map((t) => t.id));
  const todos = [
    ...(open.data ?? []),
    ...(done.data ?? []).filter(
      (t) => t.doneAt && localDay(t.doneAt) === day && !openIds.has(t.id),
    ),
  ];
  const toggle = (t: Todo) =>
    run(async () => {
      if (t.doneAt) await api.todoWiederOeffnen(t.id);
      else {
        const r = await api.todoErledigen(t.id);
        if (r.next) toast(`Nächstes Mal: ${dueLabel(r.next.dueDate, day) || "ohne Datum"}`);
      }
    });
  const newNote = async () => {
    try {
      const n = await api.notizAnlegen("Neue Notiz");
      bumpData();
      go(`/notiz/${n.id}?neu=1`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  return (
    <>
      {tab === "todos" ? (
        <>
          <form
            className="add"
            onSubmit={(e) => {
              e.preventDefault();
              const t = text.trim();
              if (!t) return;
              setText("");
              void run(() => api.todoAnlegen({ title: upper(t) }));
            }}
          >
            <label style={{ flex: 1, display: "flex", minWidth: 0 }}>
              <span className="sr">Neues Todo</span>
              <input
                className="inp"
                placeholder="Neues Todo …"
                value={text}
                onChange={(e) => setText(e.target.value)}
                enterKeyHint="done"
              />
            </label>
            <button className="addb" type="submit" aria-label="Todo anlegen">
              <Line name="plus" />
            </button>
          </form>
          {todos.length > 0 ? (
            <div className="card glass">
              {todos.map((t) => {
                const sub = todoSub(t);
                const warn = dueWarn(t, day);
                return (
                  <div
                    key={t.id}
                    className="row static"
                    {...attach({ kind: "todo", label: t.title, ref: t.id })}
                  >
                    <button
                      className="chkhit"
                      type="button"
                      aria-label={`${t.title}${t.doneAt ? " wieder offen" : " abhaken"}`}
                      onClick={() => void toggle(t)}
                    >
                      <span className={`chk${t.doneAt ? " on" : ""}`}>
                        {t.doneAt ? <Line name="check" /> : null}
                      </span>
                    </button>
                    <button
                      className="rowbtn"
                      type="button"
                      aria-label={`${t.title} bearbeiten`}
                      onClick={() => setEdit(t)}
                    >
                      <span className={`ell${t.doneAt ? " done" : ""}`}>{t.title}</span>
                      {sub ? <span className="meta ell">{sub}</span> : null}
                    </button>
                    <span className={`meta${warn ? " warn" : ""}`} style={{ flex: "none" }}>
                      {dueLabel(t.dueDate, day)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : open.data ? (
            <p className="meta" style={{ textAlign: "center", padding: "8px 0", margin: 0 }}>
              Nichts offen.
            </p>
          ) : null}
        </>
      ) : null}

      {tab === "eigene" ? (
        <>
          {(lists.data ?? []).length > 0 ? (
            <div className="card glass">
              {(lists.data ?? []).map((l) => (
                <Link
                  key={l.id}
                  href={`/liste/${l.id}`}
                  className="row"
                  {...attach({ kind: "liste", label: l.name, ref: l.id })}
                >
                  <span className="rowic">
                    <Icon name="listen" />
                  </span>
                  <span className="grow ell">{l.name}</span>
                  <span className="meta" style={{ flex: "none" }}>
                    {l.open ?? 0}
                  </span>
                  <Line name="chevron" className="chev" />
                </Link>
              ))}
            </div>
          ) : (
            <p className="meta" style={{ textAlign: "center", padding: "8px 0", margin: 0 }}>
              Noch keine eigenen Listen.
            </p>
          )}
          <p className="meta" style={{ margin: 0, textAlign: "center" }}>
            Neue Listen legt {name} auf Zuruf an: „Mach mir eine Liste für …“
          </p>
        </>
      ) : null}

      {tab === "notizen" ? (
        <div className="card glass">
          {(notes.data ?? []).map((n) => (
            <Link
              key={n.id}
              href={`/notiz/${n.id}`}
              className="row"
              {...attach({ kind: "notiz", label: n.title, ref: n.id })}
            >
              <span className="grow">
                <span className="ell">{n.title}</span>
                {firstLine(n.body) ? <span className="meta ell">{firstLine(n.body)}</span> : null}
              </span>
              <Line name="chevron" className="chev" />
            </Link>
          ))}
          <button className="row" type="button" onClick={() => void newNote()}>
            <span className="rowic">
              <Line name="plus" />
            </span>
            <span className="grow">Neue Notiz</span>
          </button>
        </div>
      ) : null}

      {edit ? (
        <TodoSheet
          todo={edit}
          today={day}
          onClose={() => setEdit(null)}
          onSaved={() => void refresh()}
        />
      ) : null}
    </>
  );
}
