import { createContext, type FormEvent, useContext, useState } from "react";
import { Line } from "../icons";
import { fmtClock } from "../voice";

/** Ab so vielen Zeilen wird gekürzt („ALLES ZEIGEN · NOCH n ZEILEN“) */
const MAX_LINES = 12;
/** Grobe Zeilenzahl: Umbrüche plus Zeilen, die in die Blase nicht in eine Zeile passen */
const CHARS_PER_LINE = 38;

const countLines = (text: string) =>
  text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / CHARS_PER_LINE)), 0);

/**
 * Wie eine Korrektur („Unsicher gehört“) zur Assistentin kommt: der Chat stellt das bereit, die Blase nutzt es.
 * Ohne Bereitstellung (z. B. alter Verlauf, Assistentin antwortet gerade) sind die Wörter nur unterstrichen.
 */
export const VoiceFixContext = createContext<{ send: (text: string) => void } | null>(null);

/** Text mit Linie unter den unsicher erkannten Wörtern; mit `onPick` sind sie antippbar */
function marked(text: string, uncertain: string[], onPick?: (word: string) => void) {
  const words = [...new Set(uncertain)].filter(Boolean);
  if (words.length === 0) return text;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp(`(${escaped})`, "g")).map((piece, i) =>
    words.includes(piece) ? (
      onPick ? (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: statische Zerlegung eines Textes
          key={i}
          type="button"
          className="vc-uncertain vc-word"
          onClick={() => onPick(piece)}
        >
          {piece}
        </button>
      ) : (
        // biome-ignore lint/suspicious/noArrayIndexKey: statische Zerlegung eines Textes
        <span key={i} className="vc-uncertain">
          {piece}
        </span>
      )
    ) : (
      piece
    ),
  );
}

/** Karte „UNSICHER GEHÖRT“: Wort ersetzen oder bestätigen */
function FixCard({
  word,
  onReplace,
  onKeep,
}: {
  word: string;
  onReplace: (replacement: string) => void;
  onKeep: () => void;
}) {
  const [value, setValue] = useState(word);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (v && v !== word) onReplace(v);
    else onKeep();
  };
  return (
    <form className="vc-fix" aria-label="Unsicher gehört" onSubmit={submit}>
      <span className="vc-fix-label">UNSICHER GEHÖRT</span>
      <input
        className="vc-fix-input"
        aria-label="Richtiges Wort"
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
      />
      <span className="vc-fix-actions">
        <button type="submit" className="vc-fix-replace" disabled={!value.trim()}>
          ERSETZEN
        </button>
        <button type="button" className="vc-fix-keep" onClick={onKeep}>
          STIMMT SO
        </button>
      </span>
    </form>
  );
}

/**
 * Nutzerblase einer Sprachnachricht (C E2): Kopfzeile mit Mikrofon und Dauer, darunter der erkannte Text.
 * Es gibt keine Wiedergabe und keine Wellenform: das Audio wird nicht gespeichert.
 */
export function VoiceBubble({
  text,
  durationSec,
  chip,
  uncertain = [],
  corrected = false,
}: {
  text: string;
  durationSec?: number;
  /** Anhang (z. B. „Bezug: Termin …“) über dem Kopf */
  chip?: string;
  uncertain?: string[];
  corrected?: boolean;
}) {
  const [all, setAll] = useState(false);
  const fix = useContext(VoiceFixContext);
  const [done, setDone] = useState<string[]>([]);
  const [replaced, setReplaced] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const lines = countLines(text);
  const cut = !all && lines > MAX_LINES;
  const label = durationSec ? `Sprachnachricht, ${durationSec} Sekunden` : "Sprachnachricht";
  return (
    <fieldset className="vc-bubble" aria-label={label}>
      {chip ? <span className="bubble-attach">{chip}</span> : null}
      <span className="vc-head">
        <Line name="mic" className="vc-mic" />
        <span>
          SPRACHNACHRICHT{durationSec ? ` · ${fmtClock(durationSec)}` : ""}
          {corrected || replaced ? " · KORRIGIERT" : ""}
        </span>
      </span>
      <span className={`vc-text${cut ? " vc-text--cut" : ""}`}>
        {marked(
          text,
          corrected ? [] : uncertain.filter((w) => !done.includes(w)),
          fix ? setPicked : undefined,
        )}
      </span>
      {picked && fix ? (
        <FixCard
          key={picked}
          word={picked}
          onKeep={() => {
            setDone((d) => [...d, picked]);
            setPicked(null);
          }}
          onReplace={(r) => {
            fix.send(
              `Korrektur zu meiner Sprachnachricht: Ich habe „${r}“ gesagt, nicht „${picked}“.`,
            );
            setDone((d) => [...d, picked]);
            setReplaced(true);
            setPicked(null);
          }}
        />
      ) : null}
      {lines > MAX_LINES ? (
        <button type="button" className="vc-more" onClick={() => setAll((a) => !a)}>
          {all ? "WENIGER" : `ALLES ZEIGEN · NOCH ${lines - MAX_LINES} ZEILEN`}
        </button>
      ) : null}
    </fieldset>
  );
}
