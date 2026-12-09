import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { VoiceBubble, VoiceFixContext } from "./VoiceBubble";

describe("Sprachnachricht-Blase", () => {
  it("kurz: Kopf mit Dauer und Text, kein Mehr-Knopf", () => {
    render(<VoiceBubble text="Setz Milch auf die Liste" durationSec={8} />);
    expect(screen.getByRole("group", { name: "Sprachnachricht, 8 Sekunden" })).toBeInTheDocument();
    expect(screen.getByText(/SPRACHNACHRICHT · 0:08/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lang: gekürzt mit „ALLES ZEIGEN · NOCH n ZEILEN“, Klick zeigt alles", async () => {
    const text = Array.from({ length: 15 }, (_, i) => `Zeile ${i + 1}`).join("\n");
    render(<VoiceBubble text={text} durationSec={40} />);
    const more = screen.getByRole("button", { name: "ALLES ZEIGEN · NOCH 3 ZEILEN" });
    await userEvent.click(more);
    expect(screen.getByRole("button", { name: "WENIGER" })).toBeInTheDocument();
  });

  it("mit Chip über dem Kopf", () => {
    render(<VoiceBubble text="Wann ist das?" chip="Termin: Zahnarzt" durationSec={3} />);
    expect(screen.getByText("Termin: Zahnarzt")).toHaveClass("bubble-attach");
  });

  it("unsicher markiert; korrigiert: ohne Linie, mit Zusatz", () => {
    const { rerender } = render(
      <VoiceBubble text="Termin bei Huber um neun" durationSec={5} uncertain={["Huber"]} />,
    );
    expect(screen.getByText("Huber")).toHaveClass("vc-uncertain");
    rerender(
      <VoiceBubble
        text="Termin bei Huber um neun"
        durationSec={5}
        uncertain={["Huber"]}
        corrected
      />,
    );
    expect(screen.getByText("Termin bei Huber um neun")).not.toHaveClass("vc-uncertain");
    expect(screen.getByText(/· KORRIGIERT/)).toBeInTheDocument();
  });

  it("ohne Dauer (alte Nachricht): nur „SPRACHNACHRICHT“", () => {
    render(<VoiceBubble text="Alt" />);
    expect(screen.getByRole("group", { name: "Sprachnachricht" })).toBeInTheDocument();
    expect(screen.getByText("SPRACHNACHRICHT")).toBeInTheDocument();
  });

  it("Tipp aufs unsichere Wort öffnet die Karte; ERSETZEN schickt die Korrektur, Linie weg, KORRIGIERT", async () => {
    const send = vi.fn();
    render(
      <VoiceFixContext.Provider value={{ send }}>
        <VoiceBubble text="Termin bei Huber um neun" durationSec={5} uncertain={["Huber"]} />
      </VoiceFixContext.Provider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Huber" }));
    expect(screen.getByText("UNSICHER GEHÖRT")).toBeInTheDocument();
    const input = screen.getByLabelText("Richtiges Wort");
    await userEvent.clear(input);
    await userEvent.type(input, "Hubert");
    await userEvent.click(screen.getByRole("button", { name: "ERSETZEN" }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toContain("„Hubert“");
    expect(send.mock.calls[0]?.[0]).toContain("„Huber“");
    expect(screen.queryByText("UNSICHER GEHÖRT")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Huber" })).not.toBeInTheDocument();
    expect(screen.getByText(/· KORRIGIERT/)).toBeInTheDocument();
  });

  it("STIMMT SO nimmt nur die Linie weg und schickt nichts", async () => {
    const send = vi.fn();
    render(
      <VoiceFixContext.Provider value={{ send }}>
        <VoiceBubble text="Termin bei Huber um neun" durationSec={5} uncertain={["Huber"]} />
      </VoiceFixContext.Provider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Huber" }));
    await userEvent.click(screen.getByRole("button", { name: "STIMMT SO" }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Huber" })).not.toBeInTheDocument();
    expect(screen.queryByText(/KORRIGIERT/)).not.toBeInTheDocument();
  });

  it("ohne Bereitstellung (alter Verlauf, Assistentin antwortet) bleibt das Wort nur unterstrichen", () => {
    render(<VoiceBubble text="Termin bei Huber" durationSec={5} uncertain={["Huber"]} />);
    expect(screen.queryByRole("button", { name: "Huber" })).not.toBeInTheDocument();
  });
});
