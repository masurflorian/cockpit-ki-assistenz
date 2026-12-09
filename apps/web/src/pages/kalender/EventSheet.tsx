import type { CalendarEvent, EventCreate, Recurrence } from "@cockpit/shared";
import { useState } from "react";
import { api, bumpData } from "../../api";
import { useToast } from "../../context";
import { RepeatPicker } from "../../repeat";
import { BottomSheet } from "../../shell/BottomSheet";
import { longDay } from "../essen/dates";

/**
 * Termin anlegen und bearbeiten (Entscheidung 2026-11-18: ein Sheet für beides). Oben wie im Prototyp Was, Tag,
 * Uhrzeit; darunter ganztägig, Ende, Ort, Wiederholung, Notiz. Änderungen gelten für die ganze Serie.
 */
export function EventSheet({
  event,
  date,
  onClose,
  onSaved,
}: {
  /** Vorhandener Termin (bearbeiten) oder keiner (anlegen) */
  event?: CalendarEvent;
  /** Vorgabe für den Tag beim Anlegen */
  date: string;
  onClose: () => void;
  onSaved?: (e: CalendarEvent) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState(event?.title ?? "");
  const [day, setDay] = useState(event?.startDate ?? date);
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [until, setUntil] = useState(event?.allDay ? event.endDate : "");
  const [start, setStart] = useState(event?.startTime ?? "10:00");
  const [end, setEnd] = useState(event?.endTime ?? "");
  const [where, setWhere] = useState(event?.location ?? "");
  const [repeat, setRepeat] = useState<Recurrence | null>(event?.recurrence ?? null);
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const invalid = !title.trim() || !day || (!allDay && !start);
  const save = async () => {
    const data: EventCreate = {
      title: title.trim(),
      startDate: day,
      allDay,
      endDate: allDay && until > day ? until : null,
      startTime: allDay ? null : start,
      endTime: allDay || !end ? null : end,
      location: where.trim() || null,
      notes: notes.trim() || null,
      recurrence: repeat,
    };
    setBusy(true);
    try {
      const r = event ? await api.terminAendern(event.id, data) : await api.terminAnlegen(data);
      bumpData();
      onSaved?.(r.event);
      onClose();
      const first = r.conflicts[0];
      toast(
        first
          ? `Überschneidet sich mit „${first.title}“`
          : event
            ? "Gespeichert"
            : `Eingetragen: ${longDay(day)}`,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      title={event ? "Termin bearbeiten" : "Neuer Termin"}
      onClose={onClose}
      foot={
        <button
          className="btn"
          type="button"
          disabled={invalid || busy}
          onClick={() => void save()}
        >
          {event ? "Speichern" : "Termin anlegen"}
        </button>
      }
    >
      <div className="form">
        <label className="flabel">
          <span className="meta">Was</span>
          <input
            className="inp"
            placeholder="z. B. Friseur"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flabel">
          <span className="meta">Tag{day ? ` · ${longDay(day)}` : ""}</span>
          <input className="inp" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <button
          className="row"
          type="button"
          aria-pressed={allDay}
          onClick={() => setAllDay((a) => !a)}
        >
          <span className={`chk${allDay ? " on" : ""}`} aria-hidden="true" />
          <span className="grow">ganztägig</span>
        </button>
        {allDay ? (
          <label className="flabel">
            <span className="meta">Bis (bei mehreren Tagen)</span>
            <input
              className="inp"
              type="date"
              min={day}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </label>
        ) : (
          <div style={{ display: "flex", gap: 10 }}>
            <label className="flabel" style={{ flex: 1 }}>
              <span className="meta">Von</span>
              <input
                className="inp"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label className="flabel" style={{ flex: 1 }}>
              <span className="meta">Bis</span>
              <input
                className="inp"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
          </div>
        )}
        <label className="flabel">
          <span className="meta">Ort</span>
          <input className="inp" value={where} onChange={(e) => setWhere(e.target.value)} />
        </label>
        <div className="flabel">
          <span className="meta">Wiederholung</span>
          <RepeatPicker value={repeat} date={day || null} onChange={setRepeat} />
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
        {event?.recurrence ? (
          <p className="meta" style={{ margin: 0 }}>
            Gilt für alle Wiederholungen.
          </p>
        ) : null}
      </div>
    </BottomSheet>
  );
}
