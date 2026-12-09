import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockApi } from "../test/api-mock";
import { ChatSheet } from "./ChatSheet";

const werkzeuge = [
  { name: "todo_loeschen", label: "Todo löschen", category: "destruktiv" },
  { name: "todo_anlegen", label: "Todo anlegen", category: "intern" },
];

const approvalSession = {
  id: "s1",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Lösch das Steuer-Todo" }] },
    {
      id: "a1",
      role: "assistant",
      parts: [
        {
          type: "tool-todos_auflisten",
          toolCallId: "c1",
          state: "output-available",
          input: {},
          output: [{ id: "t1", titel: "Steuer" }],
        },
        {
          type: "tool-todo_loeschen",
          toolCallId: "c2",
          state: "approval-requested",
          input: { id: "t1" },
          approval: { id: "ap1" },
        },
      ],
    },
  ],
};

/** Antwort des Servers als Ereignisstrom (so wie der echte Chat-Endpunkt sie liefert). */
const stream =
  (...chunks: unknown[]) =>
  () =>
    new Response(
      [...chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`), "data: [DONE]\n\n"].join(""),
      {
        headers: { "content-type": "text/event-stream" },
      },
    );
const sse = stream(
  { type: "start", messageId: "a1" },
  { type: "tool-output-available", toolCallId: "c2", output: { geloescht: "Steuer" } },
  { type: "finish" },
);
const sseDenied = stream(
  { type: "start", messageId: "a1" },
  { type: "tool-output-denied", toolCallId: "c2" },
  { type: "finish" },
);
const sseEmpty = stream({ type: "start", messageId: "x" }, { type: "finish" });

function renderSheet(props: Partial<Parameters<typeof ChatSheet>[0]> = {}) {
  return render(
    <ChatSheet open onClose={vi.fn()} name="Frieda" area="Todos" detail="" {...props} />,
  );
}

describe("Chat: Freigaben", () => {
  it("zeigt die Freigabe-Karte mit dem Titel statt der ID", async () => {
    mockApi({ "GET /api/chat/session": approvalSession, "GET /api/werkzeuge": werkzeuge });
    renderSheet();
    expect(await screen.findByText("Freigabe nötig")).toBeInTheDocument();
    expect(screen.getByText(/Todo löschen: „Steuer“\?/)).toBeInTheDocument();
    expect(screen.queryByText(/t1/)).not.toBeInTheDocument();
  });

  it("„Ja“ schickt nur die letzte Nachricht mit Freigabe und dem Bereich", async () => {
    const api = mockApi({
      "GET /api/chat/session": approvalSession,
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
    });
    renderSheet();
    await userEvent.click(await screen.findByRole("button", { name: "Ja, ausführen" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    const body = api.sent("POST", "/api/chat")[0]?.body;
    expect(body.area).toBe("Todos");
    expect(body.messages).toBeUndefined(); // nie der ganze Verlauf
    expect(body.message.id).toBe("a1");
    const part = body.message.parts.find((p: { type: string }) => p.type === "tool-todo_loeschen");
    expect(part.state).toBe("approval-responded");
    expect(part.approval).toMatchObject({ id: "ap1", approved: true });
  });

  it("„Nein“ schickt die Ablehnung", async () => {
    const api = mockApi({
      "GET /api/chat/session": approvalSession,
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sseDenied,
    });
    renderSheet();
    await userEvent.click(await screen.findByRole("button", { name: "Nein" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    const part = api
      .sent("POST", "/api/chat")[0]
      ?.body.message.parts.find((p: { type: string }) => p.type === "tool-todo_loeschen");
    expect(part.approval.approved).toBe(false);
  });
});

describe("Chat: Schutz vor Endlosschleifen", () => {
  it("sendet eine Freigabe nur einmal, auch wenn der Server kein Ergebnis dazu liefert", async () => {
    const api = mockApi({
      "GET /api/chat/session": approvalSession,
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sseEmpty,
    });
    renderSheet();
    await userEvent.click(await screen.findByRole("button", { name: "Ja, ausführen" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 300)); // Zeit für eine mögliche Wiederholung
    expect(api.sent("POST", "/api/chat")).toHaveLength(1);
  });
});

const sseNavigate = stream(
  { type: "start", messageId: "n1" },
  { type: "data-navigate", data: { path: "/kalender", label: "kalender" } },
  { type: "finish" },
);

describe("Chat: Seitenwechsel und Einrichtung", () => {
  it("meldet den Seitenwechsel, den Frieda anstößt", async () => {
    mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sseNavigate,
    });
    const onNavigate = vi.fn();
    renderSheet({ onNavigate });
    await userEvent.type(await screen.findByRole("textbox"), "Zeig den Kalender{Enter}");
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/kalender"));
  });

  it("wechselt beim erneuten Laden des Verlaufs nicht die Seite", async () => {
    mockApi({
      "GET /api/chat/session": {
        id: "s1",
        messages: [
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "data-navigate", id: "x", data: { path: "/kalender" } }],
          },
        ],
      },
      "GET /api/werkzeuge": werkzeuge,
    });
    const onNavigate = vi.fn();
    renderSheet({ onNavigate });
    await screen.findByRole("textbox");
    await new Promise((r) => setTimeout(r, 100));
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("sendet eine von außen angestoßene Nachricht genau einmal", async () => {
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
    });
    const onPromptSent = vi.fn();
    renderSheet({ prompt: "Hilf mir bei der Einrichtung.", onPromptSent });
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    expect(api.sent("POST", "/api/chat")[0]?.body.message.parts[0].text).toBe(
      "Hilf mir bei der Einrichtung.",
    );
    expect(onPromptSent).toHaveBeenCalledTimes(1);
  });
});

describe("Chat: Fehler und Tastatur", () => {
  it("zeigt bei einem Serverfehler eine Fehlerblase mit „Erneut“, die den Versuch wiederholt", async () => {
    let calls = 0;
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": () => {
        calls += 1;
        return calls === 1
          ? new Response(JSON.stringify({ error: "Modell gerade nicht erreichbar" }), {
              status: 500,
            })
          : sse();
      },
    });
    renderSheet();
    await userEvent.type(await screen.findByLabelText("Nachricht"), "Hallo{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Modell gerade nicht erreichbar|Fehler|schiefgegangen/);
    await userEvent.click(screen.getByRole("button", { name: "Erneut" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat").length).toBeGreaterThanOrEqual(2));
  });

  it("sitzt 8 pt über der Tastatur, wenn diese offen ist", async () => {
    mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
    });
    const listeners: Record<string, () => void> = {};
    const vv = {
      height: 800,
      offsetTop: 0,
      addEventListener: (t: string, fn: () => void) => {
        listeners[t] = fn;
      },
      removeEventListener: () => undefined,
    };
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    try {
      renderSheet();
      const sheet = await screen.findByLabelText("Chat mit Frieda", { selector: "section" });
      expect(sheet).not.toHaveClass("sheet-kb");
      vv.height = 480; // Tastatur kommt hoch
      listeners.resize?.();
      await waitFor(() => expect(sheet).toHaveClass("sheet-kb"));
      expect(document.documentElement.style.getPropertyValue("--kb")).toBe("320px");
    } finally {
      Object.defineProperty(window, "visualViewport", { value: undefined, configurable: true });
    }
  });
});

describe("Chat: Wischen", () => {
  const sessionWith = () =>
    mockApi({
      "GET /api/chat/session": {
        id: "s1",
        messages: [
          { id: "u1", role: "user", parts: [{ type: "text", text: "Zeig den Kalender" }] },
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "text", text: "Hier ist der Kalender." }],
          },
        ],
      },
      "GET /api/werkzeuge": werkzeuge,
    });

  const dragSheet = async (dy: number, height: number, slow = true, from = ".grip") => {
    sessionWith();
    const onClose = vi.fn();
    renderSheet({ onClose });
    await screen.findByText("Hier ist der Kalender.");
    const sheet = screen.getByLabelText("Chat mit Frieda", { selector: "section" });
    Object.defineProperty(sheet, "offsetHeight", { value: height, configurable: true });
    const head = sheet.querySelector(from) as HTMLElement;
    // Zeit vergehen lassen: sonst käme alles in derselben Millisekunde an und zählte als sehr schnelles Wischen
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    fireEvent.pointerDown(head, { pointerId: 1, clientY: 100, pointerType: "touch" });
    now += slow ? 400 : 20;
    fireEvent.pointerMove(head, { pointerId: 1, clientY: 100 + dy, pointerType: "touch" });
    fireEvent.pointerUp(head, { pointerId: 1, clientY: 100 + dy, pointerType: "touch" });
    clock.mockRestore();
    return { onClose, sheet };
  };

  it("wegwischen über 30 % schließt den Chat", async () => {
    const { onClose } = await dragSheet(300, 800);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ein kurzer, aber schneller Wisch schließt den Chat ebenfalls", async () => {
    const { onClose } = await dragSheet(60, 800, false); // 60 px in 20 ms = 3 px/ms
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("wenig wischen federt zurück und schließt nicht", async () => {
    const { onClose, sheet } = await dragSheet(60, 800);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet.style.transform).toBe(""); // zurück an seinem Platz
  });

  it("auch an der Kopfzeile (Name) lässt sich der Chat wegwischen", async () => {
    const { onClose } = await dragSheet(300, 800, true, ".shead strong");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ein Antippen des Griffs ist kein Wischen", async () => {
    const { onClose } = await dragSheet(3, 800);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Chat: Eingabezeile", () => {
  const empty = () =>
    mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
    });

  it("Ruhezustand: Plus links und Mikrofon rechts, kein Pfeil; beim Schreiben umgekehrt", async () => {
    empty();
    renderSheet();
    const field = await screen.findByLabelText("Nachricht");
    const plus = document.querySelector(".comp [aria-haspopup=menu]") as HTMLElement;
    expect(plus).toBeVisible();
    expect(screen.getByRole("button", { name: /Sprachnachricht aufnehmen/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Senden", { selector: "button" })).not.toBeInTheDocument();
    await userEvent.click(field);
    expect(plus).not.toBeVisible();
    expect(screen.queryByRole("button", { name: /Sprachnachricht aufnehmen/ })).toBeNull();
    expect(screen.getByLabelText("Senden", { selector: "button" })).toBeInTheDocument();
    await userEvent.tab(); // Fokus weg, Feld ist leer: Plus und Mikrofon kommen zurück
    expect(plus).toBeVisible();
    expect(screen.queryByLabelText("Senden", { selector: "button" })).not.toBeInTheDocument();
  });

  it("Plus öffnet die Auswahl Datei, Foto aus Galerie, Kamera", async () => {
    empty();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(screen.getByRole("button", { name: /Hinzufügen/ }));
    expect(screen.getByRole("menuitem", { name: "Datei" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Foto aus Galerie" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Kamera" })).toBeInTheDocument();
  });

  it("behält die Ansicht mit Pfeil, solange Text im Feld steht", async () => {
    empty();
    renderSheet();
    await userEvent.type(await screen.findByLabelText("Nachricht"), "Entwurf");
    await userEvent.tab();
    expect(document.querySelector(".comp [aria-haspopup=menu]")).not.toBeVisible();
    expect(screen.getByLabelText("Senden", { selector: "button" })).toBeInTheDocument();
  });

  it("Umschalt+Enter macht einen Zeilenumbruch und sendet nicht", async () => {
    const api = empty();
    renderSheet();
    const field = await screen.findByLabelText("Nachricht");
    await userEvent.type(field, "Zeile eins{Shift>}{Enter}{/Shift}Zeile zwei");
    expect(field).toHaveValue("Zeile eins\nZeile zwei");
    await new Promise((r) => setTimeout(r, 100));
    expect(api.sent("POST", "/api/chat")).toHaveLength(0);
  });

  it("sendet am Rechner mit Enter, auch mehrzeilige Nachrichten mit Umbruch", async () => {
    const api = empty();
    renderSheet();
    const field = await screen.findByLabelText("Nachricht");
    await userEvent.type(field, "Eins{Shift>}{Enter}{/Shift}Zwei{Enter}");
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    expect(api.sent("POST", "/api/chat")[0]?.body.message.parts[0].text).toBe("Eins\nZwei");
    expect(field).toHaveValue("");
  });

  it("am Handy macht Enter einen Zeilenumbruch, gesendet wird mit dem Pfeil", async () => {
    const api = empty();
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      ...real(q),
      matches: q === "(pointer: coarse)",
    })) as typeof window.matchMedia;
    try {
      renderSheet();
      const field = await screen.findByLabelText("Nachricht");
      await userEvent.type(field, "Eins{Enter}Zwei");
      expect(field).toHaveValue("Eins\nZwei");
      expect(api.sent("POST", "/api/chat")).toHaveLength(0);
      await userEvent.click(screen.getByRole("button", { name: "Senden" }));
      await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    } finally {
      window.matchMedia = real;
    }
  });
});

describe("Chat: Nachrichten", () => {
  it("sendet die Nachricht mit Bereich und offener Notiz als Kontext", async () => {
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
    });
    renderSheet({ area: "Wissen", detail: "Notiz „Zahnarzt“ (Thema Gesundheit)" });
    await userEvent.type(await screen.findByLabelText("Nachricht"), "Was steht hier?{Enter}");
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    const body = api.sent("POST", "/api/chat")[0]?.body;
    expect(body.area).toBe("Wissen – Notiz „Zahnarzt“ (Thema Gesundheit)");
    expect(body.message.role).toBe("user");
    expect(body.message.parts[0].text).toBe("Was steht hier?");
  });

  it("zeigt Antworten mit fett und Gemerkt-Hinweis, Rückgängig ruft die Aktivität auf", async () => {
    const api = mockApi({
      "GET /api/chat/session": {
        id: "s1",
        messages: [
          { id: "u1", role: "user", parts: [{ type: "text", text: "Merk dir: Zahnarzt" }] },
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "data-remembered",
                id: "l1",
                data: { logId: "l1", title: "Zahnarzt", slug: "zahnarzt", created: true },
              },
              { type: "text", text: "Gemerkt: **Dr. Beispiel**" },
            ],
          },
        ],
      },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/aktivitaet/l1/rueckgaengig": null,
    });
    renderSheet();
    expect((await screen.findByText("Dr. Beispiel")).tagName).toBe("STRONG");
    await userEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    await waitFor(() =>
      expect(api.sent("POST", "/api/aktivitaet/l1/rueckgaengig")).toHaveLength(1),
    );
    expect(await screen.findByRole("button", { name: "Wiederherstellen" })).toBeInTheDocument();
  });

  it("Neue Session ruft den Server auf und lädt einen leeren Verlauf", async () => {
    let fresh = false;
    const api = mockApi({
      "GET /api/chat/session": () =>
        fresh
          ? { id: "s2", messages: [] }
          : {
              id: "s1",
              messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "Alt" }] }],
            },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat/session": () => {
        fresh = true;
        return { id: "s2" };
      },
    });
    renderSheet();
    expect(await screen.findByText("Alt")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Neu" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat/session")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Alt")).not.toBeInTheDocument());
  });
});

describe("Chat: Sprachnachricht", () => {
  /** Nachbau von Mikrofon und Aufnahme (jsdom kennt beides nicht). */
  function fakeMicrophone(opts: { deny?: boolean; ms?: number } = {}) {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    class FakeRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      mimeType = "audio/mp4";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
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
  }

  /** Einstellung „Sofort senden“ (Standard aus: erst Prüfen) */
  const settings = (sendDirect: boolean, markUncertain = true) => ({
    "GET /api/einstellungen": {
      home: { reorder: "suggest", usageSignals: false },
      assistant: { name: "Frieda", tone: "", voice: { sendDirect, markUncertain } },
    },
  });
  const idle = (sendDirect = false) =>
    mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
      "POST /api/sprache": { text: "Setz Milch auf die Liste", durationSec: 3 },
      ...settings(sendDirect),
    });
  const micButton = () => screen.getByRole("button", { name: /Sprachnachricht aufnehmen/ });
  const stopButton = () => screen.findByRole("button", { name: "Aufnahme beenden" });

  it("Prüfen: erkannter Text ist editierbar, erst der Pfeil sendet, mit Dauer in der Markierung", async () => {
    fakeMicrophone();
    const api = idle();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    expect(await screen.findByText("Ich höre zu")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aufnahme abbrechen" })).toBeInTheDocument();

    await userEvent.click(await stopButton());
    const box = await screen.findByLabelText("Erkannter Text");
    expect(box).toHaveValue("Setz Milch auf die Liste");
    expect(screen.getByText(/SPRACHNACHRICHT · 0:03/)).toBeInTheDocument();
    // Audio ging an den eigenen Server, aber an Frieda ist noch nichts gegangen
    const upload = api.sent("POST", "/api/sprache")[0]?.body as FormData;
    expect(upload.get("audio")).toBeInstanceOf(File);
    expect(api.sent("POST", "/api/chat")).toHaveLength(0);

    await userEvent.clear(box);
    await userEvent.type(box, "Setz Hafermilch auf die Liste");
    await userEvent.click(screen.getByRole("button", { name: "Senden" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    expect(api.sent("POST", "/api/chat")[0]?.body.message.parts[0].text).toBe(
      "[Sprachnachricht 3s]\nSetz Hafermilch auf die Liste",
    );
    expect(await screen.findByText(/Setz Hafermilch auf die Liste/)).toBeInTheDocument();
    expect(screen.queryByText(/\[Sprachnachricht/)).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("Sofort senden überspringt das Prüfen", async () => {
    fakeMicrophone();
    const api = idle(true);
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await waitFor(() => expect(api.calls.some((c) => c.path === "/api/einstellungen")).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    expect(screen.queryByLabelText("Erkannter Text")).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("unsicher erkannte Wörter gehen als eigene Zeile an die Assistentin, die Blase unterstreicht sie", async () => {
    fakeMicrophone();
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
      "POST /api/sprache": {
        text: "Termin bei Huber um neun",
        uncertain: ["Huber", "neun"],
        durationSec: 5,
      },
      ...settings(false),
    });
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    await userEvent.click(await screen.findByRole("button", { name: "Senden" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    expect(api.sent("POST", "/api/chat")[0]?.body.message.parts[0].text).toBe(
      "[Sprachnachricht 5s]\nTermin bei Huber um neun\n[Unsicher erkannt: Huber, neun]",
    );
    expect(await screen.findByText("Huber")).toHaveClass("vc-uncertain");
    expect(screen.queryByText(/Unsicher erkannt/)).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("Neu aufnehmen im Prüfen startet eine neue Aufnahme, Verwerfen holt sich zurück", async () => {
    fakeMicrophone();
    const api = idle();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    await screen.findByLabelText("Erkannter Text");
    await userEvent.click(screen.getByRole("button", { name: "Text verwerfen" }));
    expect(screen.getByText(/Verworfen/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Zurückholen" }));
    expect(await screen.findByLabelText("Erkannter Text")).toHaveValue("Setz Milch auf die Liste");
    await userEvent.click(screen.getByRole("button", { name: "NEU AUFNEHMEN" }));
    expect(await screen.findByText("Ich höre zu")).toBeInTheDocument();
    expect(api.sent("POST", "/api/chat")).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it("Leiste-Mikrofon öffnet den Chat und startet die Aufnahme", async () => {
    fakeMicrophone();
    idle();
    const { rerender } = renderSheet({ recordRequest: 0 });
    await screen.findByLabelText("Nachricht");
    rerender(
      <ChatSheet open onClose={vi.fn()} name="Frieda" area="Todos" detail="" recordRequest={1} />,
    );
    expect(await screen.findByText("Ich höre zu")).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("Abbrechen sendet nichts", async () => {
    fakeMicrophone();
    const api = idle();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await screen.findByRole("button", { name: "Aufnahme abbrechen" }));
    expect(api.sent("POST", "/api/sprache")).toHaveLength(0);
    expect(api.sent("POST", "/api/chat")).toHaveLength(0);
    expect(micButton()).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("verweigertes Mikrofon: verständliche Meldung mit Tastatur-Knopf statt stillem Scheitern", async () => {
    fakeMicrophone({ deny: true });
    idle();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Ich darf das Mikrofon nicht benutzen/,
    );
    expect(screen.getByRole("button", { name: "TASTATUR ÖFFNEN" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("zu kurze Aufnahme wird nicht hochgeladen, Hinweis statt Fehler", async () => {
    fakeMicrophone({ ms: 200 });
    const api = idle();
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    expect(await screen.findByRole("status")).toHaveTextContent(/Zu kurz/);
    expect(api.sent("POST", "/api/sprache")).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it("nichts verstanden: Fehlerblase mit Neu aufnehmen, nichts geht an Frieda", async () => {
    fakeMicrophone();
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
      "POST /api/sprache": () =>
        new Response(
          JSON.stringify({ error: "Ich habe nichts verstanden. Sprich bitte noch einmal." }),
          { status: 400 },
        ),
      ...settings(false),
    });
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(/nichts verstanden/);
    expect(screen.getByRole("button", { name: "NEU AUFNEHMEN" })).toBeInTheDocument();
    expect(api.sent("POST", "/api/chat")).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it("Serverfehler: Fehlerblase mit Erneut, die Aufnahme bleibt; Erneut klappt", async () => {
    fakeMicrophone();
    let calls = 0;
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": werkzeuge,
      "POST /api/chat": sse,
      "POST /api/sprache": () =>
        ++calls === 1
          ? new Response(JSON.stringify({ error: "kaputt" }), { status: 500 })
          : { text: "Hallo Frieda", durationSec: 2 },
      ...settings(false),
    });
    renderSheet();
    await screen.findByLabelText("Nachricht");
    await userEvent.click(micButton());
    await userEvent.click(await stopButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Deine Aufnahme ist noch da");
    await userEvent.click(screen.getByRole("button", { name: "ERNEUT" }));
    expect(await screen.findByLabelText("Erkannter Text")).toHaveValue("Hallo Frieda");
    expect(api.sent("POST", "/api/sprache")).toHaveLength(2);
    vi.restoreAllMocks();
  });
});
