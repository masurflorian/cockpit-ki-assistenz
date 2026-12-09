import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/**
 * Zustände einer Sprachnachricht (UMSETZUNG 5.9b): idle → recording → recognizing → review → idle, dazu error.
 * Ohne „Prüfen“ (Einstellung „Sofort senden“) geht es von recognizing direkt zurück nach idle.
 */
export type VoiceState = "idle" | "recording" | "recognizing" | "review" | "error";

/** Längste Aufnahme (der Server nimmt höchstens 2 Minuten): bei 115 s stoppt sie von selbst */
export const MAX_RECORD_SECONDS = 115;
/** Ab hier warnt die Leiste („Noch n s“) */
export const WARN_AT_SECONDS = 105;
export const MIN_RECORD_MS = 700;
/** So lange wartet die Erkennung, dann bleibt die Aufnahme zum erneuten Versuch erhalten */
export const RECOGNIZE_TIMEOUT_MS = 20_000;
const LEVEL_BARS = 7;
const LEVEL_EVERY_MS = 100;

export type VoiceErrorKind = "denied" | "unsupported" | "empty" | "server" | "other";

export interface VoiceError {
  kind: VoiceErrorKind;
  text: string;
}

export interface VoiceResult {
  text: string;
  uncertain: string[];
  durationSec: number;
}

/** Safari nimmt mp4 (AAC) auf, Chrome und Firefox webm (Opus). */
export function pickMimeType(): string | undefined {
  const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  return candidates.find((t) => globalThis.MediaRecorder?.isTypeSupported?.(t));
}

export const VOICE_TEXTS = {
  short: "Zu kurz. Tippe aufs Mikrofon, sprich, tippe auf Stopp.",
  denied:
    "Ich darf das Mikrofon nicht benutzen. Erlaube es in den iOS-Einstellungen oder nimm das Diktat der Tastatur.",
  unsupported: "Hier kann ich nicht aufnehmen. Das Diktat der Tastatur geht trotzdem.",
  empty: "Ich habe nichts verstanden. Sprich bitte noch einmal.",
  server: "Die Erkennung antwortet nicht. Deine Aufnahme ist noch da.",
} as const;

export function voiceError(e: unknown): VoiceError {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return { kind: "denied", text: VOICE_TEXTS.denied };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return { kind: "unsupported", text: VOICE_TEXTS.unsupported };
  }
  const msg = e instanceof Error ? e.message : "";
  if (/nichts verstanden/i.test(msg)) return { kind: "empty", text: VOICE_TEXTS.empty };
  return { kind: "server", text: VOICE_TEXTS.server };
}

/** Rückwärtskompatibel: Text zu einem Fehler */
export const voiceErrorText = (e: unknown) => voiceError(e).text;

/** Zweite Zeile einer Sprachnachricht: Wörter, die die Erkennung nur unsicher gehört hat */
export const UNSURE_PREFIX = "[Unsicher erkannt: ";

/** Erkannten Text um die Zeile „[Unsicher erkannt: …]“ ergänzen (die Blase zeigt sie nicht, die Assistentin fragt gezielt nach) */
export function withUncertain(text: string, uncertain: string[] | undefined): string {
  const words = (uncertain ?? []).map((w) => w.replace(/[[\]\n]/g, "").trim()).filter(Boolean);
  return words.length > 0 ? `${text}\n${UNSURE_PREFIX}${words.join(", ")}]` : text;
}

/** Wie der Text einer Sprachnachricht beginnt: `[Sprachnachricht 8s]` (alte Nachrichten ohne Dauer: `[Sprachnachricht]`) */
export const voiceMark = (durationSec?: number) =>
  durationSec && durationSec > 0 ? `[Sprachnachricht ${durationSec}s]` : "[Sprachnachricht]";

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Verbleibende Sekunden für die Vorwarnung, sonst null */
export const warnRemaining = (seconds: number): number | null =>
  seconds >= WARN_AT_SECONDS ? Math.max(0, MAX_RECORD_SECONDS - seconds) : null;

export const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Sprachnachricht aufnehmen und lokal erkennen lassen: einmal tippen = Aufnahme, Stopp = Erkennung, dann Prüfen
 * (oder gleich senden). Das Audio bleibt nur im Arbeitsspeicher, geht an den eigenen Server und wird dort nicht
 * gespeichert; nach dem Senden oder Verwerfen ist es weg.
 */
export function useVoiceRecorder({
  sendDirect,
  onResult,
}: {
  sendDirect: boolean;
  /** Bei `sendDirect` direkt aus der Erkennung; sonst nach dem Prüfen über `send()` */
  onResult: (r: VoiceResult) => void;
}) {
  const [state, setState] = useState<VoiceState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState<number[]>([]);
  const [review, setReview] = useState<VoiceResult | null>(null);
  const [error, setError] = useState<VoiceError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [discarded, setDiscarded] = useState<VoiceResult | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const levelTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);
  const cancelled = useRef(false);
  // Aufnahme für „Erneut“ nach einem Serverfehler (nur im Arbeitsspeicher)
  const kept = useRef<{ blob: Blob; duration: number } | null>(null);
  const handlers = useRef({ onResult, sendDirect });
  handlers.current = { onResult, sendDirect };

  const showNotice = useCallback((text: string, ms = 5000) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => {
      setNotice(null);
      setDiscarded(null);
    }, ms);
  }, []);

  const stopTimers = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    if (levelTimer.current) clearInterval(levelTimer.current);
    timer.current = null;
    levelTimer.current = null;
    void audioCtx.current?.close().catch(() => undefined);
    audioCtx.current = null;
    setLevel([]);
  }, []);

  const cleanup = useCallback(() => {
    stopTimers();
    for (const t of stream.current?.getTracks() ?? []) t.stop();
    stream.current = null;
    recorder.current = null;
    chunks.current = [];
  }, [stopTimers]);

  /** Aufnahme zur Erkennung schicken (auch für „Erneut“) */
  const recognize = useCallback(async (blob: Blob, duration: number) => {
    kept.current = { blob, duration };
    setState("recognizing");
    setError(null);
    try {
      const res = await Promise.race([
        api.sprache(blob),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Zeit")), RECOGNIZE_TIMEOUT_MS),
        ),
      ]);
      kept.current = null;
      const result: VoiceResult = {
        text: res.text,
        uncertain: res.uncertain ?? [],
        durationSec: res.durationSec ?? Math.max(1, Math.round(duration / 1000)),
      };
      if (handlers.current.sendDirect) {
        setState("idle");
        handlers.current.onResult(result);
      } else {
        setReview(result);
        setState("review");
      }
    } catch (e) {
      const err = voiceError(e);
      if (err.kind !== "server") kept.current = null;
      setError(err);
      setState("error");
    }
  }, []);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  /** Abbrechen verwirft alles, auch die Aufnahme */
  const cancel = useCallback(() => {
    cancelled.current = true;
    kept.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    else cleanup();
    setState("idle");
    setSeconds(0);
    setError(null);
  }, [cleanup]);

  const start = useCallback(async () => {
    if (state === "recording" || state === "recognizing") return;
    setError(null);
    setNotice(null);
    setReview(null);
    kept.current = null;
    if (!globalThis.MediaRecorder || !navigator.mediaDevices?.getUserMedia) {
      setError({ kind: "unsupported", text: VOICE_TEXTS.unsupported });
      setState("error");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const mimeType = pickMimeType();
      const rec = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      recorder.current = rec;
      chunks.current = [];
      cancelled.current = false;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      rec.onstop = () => {
        const duration = Date.now() - startedAt.current;
        const blob = new Blob(chunks.current, { type: rec.mimeType || mimeType || "audio/webm" });
        const wasCancelled = cancelled.current;
        cleanup();
        setSeconds(0);
        if (wasCancelled) return;
        if (duration < MIN_RECORD_MS || blob.size === 0) {
          setState("idle");
          showNotice(VOICE_TEXTS.short);
          return;
        }
        void recognize(blob, duration);
      };
      startedAt.current = Date.now();
      rec.start();
      setState("recording");
      setSeconds(0);
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt.current) / 1000);
        setSeconds(s);
        if (s >= MAX_RECORD_SECONDS && rec.state === "recording") rec.stop();
      }, 250);
      // Pegel: 7 Striche alle 100 ms; bei reduzierter Bewegung gar nicht
      const Ctx =
        globalThis.AudioContext ??
        (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx && !prefersReducedMotion()) {
        try {
          const ctx = new Ctx();
          audioCtx.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          ctx.createMediaStreamSource(media).connect(analyser);
          const data = new Uint8Array(analyser.fftSize);
          levelTimer.current = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            const size = Math.floor(data.length / LEVEL_BARS);
            const bars: number[] = [];
            for (let b = 0; b < LEVEL_BARS; b++) {
              let peak = 0;
              for (let i = b * size; i < (b + 1) * size; i++) {
                peak = Math.max(peak, Math.abs((data[i] ?? 128) - 128) / 128);
              }
              bars.push(Math.min(1, peak * 3));
            }
            setLevel(bars);
          }, LEVEL_EVERY_MS);
        } catch {
          /* ohne Pegel geht es auch */
        }
      }
    } catch (e) {
      cleanup();
      const err = voiceError(e);
      setError(err);
      setState("error");
    }
  }, [state, cleanup, recognize, showNotice]);

  /** Erneut erkennen lassen (nach einem Serverfehler) */
  const retry = useCallback(() => {
    if (kept.current) void recognize(kept.current.blob, kept.current.duration);
  }, [recognize]);

  /** Fehler schließen; eine behaltene Aufnahme wird dabei verworfen */
  const dismiss = useCallback(() => {
    kept.current = null;
    setError(null);
    setState("idle");
  }, []);

  /** Text im Prüfen-Schritt ändern */
  const setReviewText = useCallback(
    (text: string) => setReview((r) => (r ? { ...r, text } : r)),
    [],
  );

  /** Prüfen: verwerfen (5 s „Zurückholen“) */
  const discard = useCallback(() => {
    setDiscarded(review);
    setReview(null);
    setState("idle");
    showNotice("Verworfen");
  }, [review, showNotice]);

  const restore = useCallback(() => {
    if (!discarded) return;
    setReview(discarded);
    setDiscarded(null);
    setNotice(null);
    setState("review");
  }, [discarded]);

  /** Prüfen → senden: gibt das Ergebnis an `onResult` */
  const send = useCallback(() => {
    if (!review?.text.trim()) return;
    const r = review;
    setReview(null);
    setState("idle");
    handlers.current.onResult({ ...r, text: r.text.trim() });
  }, [review]);

  /** Prüfen → neu aufnehmen */
  const rerecord = useCallback(() => {
    setReview(null);
    setState("idle");
    void start();
  }, [start]);

  // Beim Schließen des Chats: Mikrofon freigeben, nichts senden
  useEffect(
    () => () => {
      cancelled.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      cleanup();
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [cleanup],
  );

  return {
    state,
    seconds,
    remaining: state === "recording" ? warnRemaining(seconds) : null,
    level,
    review,
    error,
    notice,
    canRestore: !!discarded,
    start,
    stop,
    cancel,
    retry,
    dismiss,
    setReviewText,
    discard,
    restore,
    send,
    rerecord,
  };
}
