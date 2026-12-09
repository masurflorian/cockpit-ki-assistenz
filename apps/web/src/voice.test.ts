import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "./test/api-mock";
import {
  fmtClock,
  MAX_RECORD_SECONDS,
  useVoiceRecorder,
  voiceError,
  voiceMark,
  WARN_AT_SECONDS,
  warnRemaining,
  withUncertain,
} from "./voice";

/** Nachbau von Mikrofon und Aufnahme: `ms` ist die Aufnahmedauer beim Stoppen. */
function fakeMic(opts: { ms?: number; deny?: boolean } = {}) {
  let now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const recorders: { stop: () => void }[] = [];
  class FakeRecorder {
    static isTypeSupported = () => true;
    state = "inactive";
    mimeType = "audio/mp4";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor() {
      recorders.push(this);
    }
    start() {
      this.state = "recording";
    }
    stop() {
      now += opts.ms ?? 3000;
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        if (opts.deny) throw new DOMException("denied", "NotAllowedError");
        return { getTracks: () => [{ stop: () => undefined }] };
      },
    },
  });
  return {
    recorders,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("Sprachnachricht: Zustände", () => {
  it("Übergänge idle → recording → recognizing → review → idle", async () => {
    fakeMic();
    mockApi({ "POST /api/sprache": { text: "Hallo", durationSec: 3 } });
    const onResult = vi.fn();
    const { result } = renderHook(() => useVoiceRecorder({ sendDirect: false, onResult }));
    expect(result.current.state).toBe("idle");
    await act(async () => void (await result.current.start()));
    expect(result.current.state).toBe("recording");
    await act(async () => result.current.stop());
    await waitFor(() => expect(result.current.state).toBe("review"));
    expect(result.current.review?.text).toBe("Hallo");
    act(() => result.current.setReviewText("Hallo Welt"));
    act(() => result.current.send());
    expect(result.current.state).toBe("idle");
    expect(onResult).toHaveBeenCalledWith({ text: "Hallo Welt", uncertain: [], durationSec: 3 });
  });

  it("Sofort senden: recognizing → idle ohne Prüfen", async () => {
    fakeMic();
    mockApi({ "POST /api/sprache": { text: "Hallo", durationSec: 3 } });
    const onResult = vi.fn();
    const { result } = renderHook(() => useVoiceRecorder({ sendDirect: true, onResult }));
    await act(async () => void (await result.current.start()));
    await act(async () => result.current.stop());
    await waitFor(() => expect(onResult).toHaveBeenCalled());
    expect(result.current.state).toBe("idle");
  });

  it("unter 0,7 s: Hinweis, kein Upload", async () => {
    fakeMic({ ms: 300 });
    const api = mockApi({ "POST /api/sprache": { text: "x" } });
    const { result } = renderHook(() => useVoiceRecorder({ sendDirect: false, onResult: vi.fn() }));
    await act(async () => void (await result.current.start()));
    await act(async () => result.current.stop());
    expect(result.current.state).toBe("idle");
    expect(result.current.notice).toMatch(/Zu kurz/);
    expect(api.sent("POST", "/api/sprache")).toHaveLength(0);
  });

  it("Abbruch verwirft: kein Upload, zurück auf idle", async () => {
    fakeMic();
    const api = mockApi({ "POST /api/sprache": { text: "x" } });
    const { result } = renderHook(() => useVoiceRecorder({ sendDirect: false, onResult: vi.fn() }));
    await act(async () => void (await result.current.start()));
    act(() => result.current.cancel());
    expect(result.current.state).toBe("idle");
    expect(api.sent("POST", "/api/sprache")).toHaveLength(0);
  });

  it("Fehlerarten: verweigert, nicht unterstützt, nichts verstanden, Server", async () => {
    expect(voiceError(new DOMException("x", "NotAllowedError")).kind).toBe("denied");
    expect(voiceError(new DOMException("x", "NotFoundError")).kind).toBe("unsupported");
    expect(
      voiceError(new Error("Ich habe nichts verstanden. Sprich bitte noch einmal.")).kind,
    ).toBe("empty");
    expect(voiceError(new Error("500")).kind).toBe("server");

    fakeMic({ deny: true });
    const { result } = renderHook(() => useVoiceRecorder({ sendDirect: false, onResult: vi.fn() }));
    await act(async () => void (await result.current.start()));
    expect(result.current.state).toBe("error");
    expect(result.current.error?.kind).toBe("denied");
  });

  it("105 s Vorwarnung, 115 s Stopp", () => {
    expect(warnRemaining(WARN_AT_SECONDS - 1)).toBeNull();
    expect(warnRemaining(WARN_AT_SECONDS)).toBe(MAX_RECORD_SECONDS - WARN_AT_SECONDS);
    expect(warnRemaining(MAX_RECORD_SECONDS)).toBe(0);
    expect(MAX_RECORD_SECONDS).toBe(115);
  });

  it("Hilfen: Markierung mit Dauer, Uhr, unsichere Wörter", () => {
    expect(voiceMark(8)).toBe("[Sprachnachricht 8s]");
    expect(voiceMark()).toBe("[Sprachnachricht]");
    expect(fmtClock(75)).toBe("1:15");
    expect(withUncertain("Hallo", ["Huber"])).toBe("Hallo\n[Unsicher erkannt: Huber]");
  });
});
