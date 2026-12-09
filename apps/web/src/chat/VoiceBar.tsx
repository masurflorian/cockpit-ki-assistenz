import { useEffect, useRef } from "react";
import { fmtClock, type useVoiceRecorder, VOICE_TEXTS } from "../voice";

type Voice = ReturnType<typeof useVoiceRecorder>;

const HINT_KEY = "cockpit-voice-hint";
const HINT_TIMES = 3;

/** Der Datenschutz-Hinweis erscheint bei den ersten drei Aufnahmen */
export function useVoiceHint(active: boolean): string | null {
  const shown = useRef<string | null>(null);
  if (active && shown.current === null) {
    let n = 0;
    try {
      n = Number(localStorage.getItem(HINT_KEY) ?? "0");
      if (n < HINT_TIMES) localStorage.setItem(HINT_KEY, String(n + 1));
    } catch {
      /* Speicher gesperrt: Hinweis einfach zeigen */
    }
    shown.current =
      n < HINT_TIMES ? "Dein Audio wird nur auf deinem Server erkannt und nicht gespeichert." : "";
  }
  if (!active) shown.current = null;
  return shown.current || null;
}

/** Eingabeleiste während der Aufnahme, der Erkennung und im Prüfen-Schritt (C E1). */
export function VoiceBar({
  voice,
  narrow = false,
  rail = false,
}: {
  voice: Voice;
  narrow?: boolean;
  /** Chat-Spalte am Desktop auf 56 eingeklappt: senkrechte Mini-Leiste */
  rail?: boolean;
}) {
  const reviewRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (voice.state === "review") reviewRef.current?.focus();
  }, [voice.state]);

  if (rail && (voice.state === "recording" || voice.state === "recognizing")) {
    const rec = voice.state === "recording";
    return (
      <div
        className={`vc-bar vc-bar--rail${rec && voice.remaining !== null ? " vc-bar--warn" : ""}`}
      >
        <span className="vc-dot" aria-hidden="true" />
        <span className="vc-time">{rec ? fmtClock(voice.seconds) : "…"}</span>
        {rec ? (
          <button
            type="button"
            className="vc-stop"
            aria-label="Aufnahme beenden"
            title="Aufnahme beenden"
            onClick={voice.stop}
          >
            <span aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="vc-x vc-x--small"
          aria-label="Aufnahme abbrechen"
          title="Abbrechen"
          onClick={voice.cancel}
        >
          ×
        </button>
      </div>
    );
  }
  if (voice.state === "recording") {
    const warn = voice.remaining !== null;
    const bars = Array.from({ length: narrow ? 5 : 7 }, (_, i) => voice.level[i] ?? 0);
    return (
      <div className={`vc-bar vc-bar--rec${warn ? " vc-bar--warn" : ""}`}>
        <button
          type="button"
          className="vc-x"
          aria-label="Aufnahme abbrechen"
          title="Abbrechen"
          onClick={voice.cancel}
        >
          ×
        </button>
        <span className="vc-dot" aria-hidden="true" />
        <span className="vc-time">{fmtClock(voice.seconds)}</span>
        <span className="vc-level" aria-hidden="true">
          {bars.map((v, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: feste Striche
            <span key={i} style={{ height: `${5 + Math.round(v * 15)}px` }} />
          ))}
        </span>
        {narrow ? null : (
          <span className="vc-hear">{warn ? `Noch ${voice.remaining} s` : "Ich höre zu"}</span>
        )}
        <button
          type="button"
          className="vc-stop"
          aria-label="Aufnahme beenden"
          title="Aufnahme beenden"
          onClick={voice.stop}
        >
          <span aria-hidden="true" />
        </button>
        <span className="sr-live" aria-live="polite">
          {warn && voice.remaining === 10 ? "Noch 10 Sekunden" : ""}
        </span>
      </div>
    );
  }
  if (voice.state === "recognizing") {
    return (
      <div className="vc-bar vc-bar--wait">
        <button
          type="button"
          className="vc-x"
          aria-label="Aufnahme abbrechen"
          title="Abbrechen"
          onClick={voice.cancel}
        >
          ×
        </button>
        <span className="vc-wait">Wird erkannt …</span>
        <span className="sr-live" aria-live="polite">
          Aufnahme beendet, wird erkannt
        </span>
      </div>
    );
  }
  if (voice.state === "review" && voice.review) {
    const r = voice.review;
    return (
      <div className="vc-bar vc-bar--review">
        <div className="vc-review-head">
          <span>SPRACHNACHRICHT · {fmtClock(r.durationSec)}</span>
          <button type="button" className="vc-again" onClick={voice.rerecord}>
            NEU AUFNEHMEN
          </button>
        </div>
        <div className="vc-review-row">
          <button
            type="button"
            className="vc-x"
            aria-label="Text verwerfen"
            title="Verwerfen"
            onClick={voice.discard}
          >
            ×
          </button>
          <textarea
            ref={reviewRef}
            className="vc-review-text"
            aria-label="Erkannter Text"
            rows={2}
            value={r.text}
            onChange={(e) => voice.setReviewText(e.target.value)}
          />
          <button
            type="button"
            className="send vc-send"
            aria-label="Senden"
            disabled={!r.text.trim()}
            onClick={voice.send}
          >
            ↑
          </button>
        </div>
        <span className="sr-live" aria-live="polite">
          Text erkannt, bitte prüfen
        </span>
      </div>
    );
  }
  return null;
}

/** Fehlerblase über der Eingabe (C E2) */
export function VoiceErrorBubble({ voice, onKeyboard }: { voice: Voice; onKeyboard?: () => void }) {
  const e = voice.error;
  if (!e) return null;
  return (
    <div className="vc-error" role="alert">
      <p>{e.text}</p>
      <div className="vc-error-actions">
        {e.kind === "server" ? (
          <>
            <button type="button" onClick={voice.retry}>
              ERNEUT
            </button>
            <button type="button" onClick={voice.dismiss}>
              VERWERFEN
            </button>
          </>
        ) : e.kind === "empty" ? (
          <button
            type="button"
            onClick={() => {
              voice.dismiss();
              void voice.start();
            }}
          >
            NEU AUFNEHMEN
          </button>
        ) : e.kind === "denied" ? (
          <button type="button" onClick={onKeyboard ?? voice.dismiss}>
            TASTATUR ÖFFNEN
          </button>
        ) : (
          <button type="button" onClick={voice.dismiss}>
            OK
          </button>
        )}
      </div>
    </div>
  );
}

export { VOICE_TEXTS };
