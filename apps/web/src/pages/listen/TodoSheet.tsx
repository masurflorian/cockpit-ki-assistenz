import type { Recurrence, Todo } from "@cockpit/shared";
import { useContext, useState } from "react";
import { api, bumpData } from "../../api";
import { ChatActionsContext, useAssistantName, useToast } from "../../context";
import { Line } from "../../icons";
import { RepeatPicker } from "../../repeat";
import { BottomSheet } from "../../shell/BottomSheet";
import { addDays } from "../essen/dates";
import { dueLabel } from "./todoText";

/** Todo bearbeiten (Entscheidung 2026-11-18): Titel, Fällig am, Wiederholung, Notiz, Löschen, Besprechen */
export function TodoSheet({
  todo,
  today,
  onClose,
  onSaved,
}: {
  todo: Todo;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const name = useAssistantName();
  const toast = useToast();
  const { discuss } = useContext(ChatActionsContext);
  const [title, setTitle] = useState(todo.title);
  const [due, setDue] = useState(todo.dueDate ?? "");
  const [repeat, setRepeat] = useState<Recurrence | null>(todo.recurrence);
  const [notes, setNotes] = useState(todo.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      bumpData();
      onSaved();
      onClose();
      if (msg) toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const save = () =>
    run(() =>
      api.todoAendern(todo.id, {
        title: title.trim(),
        dueDate: due || null,
        notes: notes.trim() || null,
        recurrence: repeat,
      }),
    );
  const quick: [string, string][] = [
    [today, "Heute"],
    [addDays(today, 1), "Morgen"],
    ["", "Ohne"],
  ];

  return (
    <BottomSheet
      title="Todo"
      onClose={onClose}
      foot={
        <button className="btn" type="button" disabled={!title.trim()} onClick={() => void save()}>
          Speichern
        </button>
      }
    >
      <div className="form">
        <label className="flabel">
          <span className="meta">Was</span>
          <input className="inp" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="flabel">
          <span className="meta">Fällig{due ? ` · ${dueLabel(due, today)}` : ""}</span>
          <div className="chips" style={{ padding: 0 }}>
            {quick.map(([v, l]) => (
              <button
                key={l}
                className={`chip${due === v ? " on" : ""}`}
                type="button"
                aria-pressed={due === v}
                onClick={() => setDue(v)}
              >
                {l}
              </button>
            ))}
          </div>
          <input
            className="inp"
            type="date"
            aria-label="Fällig am"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
        <div className="flabel">
          <span className="meta">Wiederholung</span>
          <RepeatPicker value={repeat} date={due || null} onChange={setRepeat} />
          {repeat && !due ? (
            <span className="meta">Ohne Datum zählt die Wiederholung ab dem Abhaken.</span>
          ) : null}
        </div>
        <label className="flabel">
          <span className="meta">Notiz</span>
          <textarea
            className="inp ta"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {confirmDelete ? (
            <button
              className="btn btn2 danger"
              type="button"
              onClick={() => void run(() => api.todoLoeschen(todo.id), "Todo gelöscht")}
            >
              Wirklich löschen
            </button>
          ) : (
            <button className="btn btn2" type="button" onClick={() => setConfirmDelete(true)}>
              <Line name="trash" />
              Löschen
            </button>
          )}
          <button
            className="btn btn2"
            type="button"
            onClick={() => {
              onClose();
              discuss?.({ kind: "todo", label: todo.title, ref: todo.id });
            }}
          >
            Mit {name} besprechen
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
