import { AppError } from "./errors.js";

/** Lokale Spracherkennung: Audio rein, Text raus. Nichts wird gespeichert. */
export interface Transcriber {
  transcribe(
    audio: Uint8Array,
    type: string,
  ): Promise<{ text: string; audioSeconds?: number; uncertain?: string[] }>;
}

/** Kein Dienst eingerichtet: Sprachnachrichten sind aus. */
export const noTranscriber: Transcriber = {
  async transcribe() {
    throw new AppError(503, "Spracherkennung ist nicht eingerichtet");
  },
};

const extFor = (type: string) =>
  type.includes("mp4") || type.includes("m4a") || type.includes("aac")
    ? "m4a"
    : type.includes("wav")
      ? "wav"
      : type.includes("ogg")
        ? "ogg"
        : "webm";

/** Unsicher erkannte Wörter vom Dienst: nur kurze Texte, höchstens 8 (alte Dienste liefern nichts) */
export function cleanUncertain(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((w): w is string => typeof w === "string" && w.trim().length > 0)
    .map((w) => w.trim().slice(0, 40))
    .slice(0, 8);
}

/** Spricht mit dem Container `stt` (Parakeet): POST /transcribe mit der Aufnahme als Datei. */
export function httpTranscriber(baseUrl: string, timeoutMs = 120_000): Transcriber {
  return {
    async transcribe(audio, type) {
      const form = new FormData();
      form.append("audio", new File([audio as BlobPart], `aufnahme.${extFor(type)}`, { type }));
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/transcribe`, {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new AppError(503, "Die Spracherkennung antwortet nicht. Läuft der Dienst?");
      }
      if (!res.ok) {
        const detail = await res
          .json()
          .then((j: { detail?: string }) => j.detail)
          .catch(() => undefined);
        // 4xx des Dienstes (zu kurz, zu lang, nicht lesbar) sind verständliche Fehler der Aufnahme
        if (res.status === 413 || res.status === 422)
          throw new AppError(400, detail ?? "Aufnahme nicht brauchbar");
        throw new AppError(503, "Die Spracherkennung ist gerade nicht verfügbar");
      }
      const json = (await res.json()) as {
        text?: string;
        audioSeconds?: number;
        uncertain?: unknown;
      };
      return {
        text: (json.text ?? "").trim(),
        audioSeconds: json.audioSeconds,
        uncertain: cleanUncertain(json.uncertain),
      };
    },
  };
}

/**
 * Häufige Verhörer des Assistentennamens korrigieren (Parakeet kennt keine Hinweiswörter):
 * „Frida“ und „Freda“ → „Frieda“, wenn der Assistent so heißt.
 */
export function fixAssistantName(text: string, name: string): string {
  if (name.toLowerCase() !== "frieda") return text;
  return text.replace(/\b(frida|freda|friede)\b/gi, (m) =>
    m[0] === m[0]?.toUpperCase() ? name : name.toLowerCase(),
  );
}
