import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatActionsContext } from "../context";
import { AddMenu } from "./AddMenu";

const setup = () => {
  const pickDocument = vi.fn();
  const onClose = vi.fn();
  render(
    <ChatActionsContext.Provider value={{ ask: vi.fn(), open: vi.fn(), pickDocument }}>
      <AddMenu onClose={onClose} />
    </ChatActionsContext.Provider>,
  );
  return { pickDocument, onClose };
};

describe("Plus-Menü", () => {
  it("bietet Datei, Foto aus Galerie und Kamera", () => {
    setup();
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      "Datei",
      "Foto aus Galerie",
      "Kamera",
    ]);
  });

  it.each([
    ["Foto aus Galerie", "galerie"],
    ["Kamera", "kamera"],
  ])("%s wählt die Quelle %s und schließt das Menü", async (label, kind) => {
    const { pickDocument, onClose } = setup();
    await userEvent.click(screen.getByRole("menuitem", { name: label }));
    expect(pickDocument).toHaveBeenCalledWith(kind);
    expect(onClose).toHaveBeenCalled();
  });

  it("Datei öffnet die Wahl zwischen Datei auswählen und Dokument scannen", async () => {
    const { pickDocument, onClose } = setup();
    await userEvent.click(screen.getByRole("menuitem", { name: "Datei" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      "Zurück",
      "Datei auswählen",
      "Dokument scannen",
    ]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Dokument scannen" }));
    expect(pickDocument).toHaveBeenCalledWith("scannen");
    expect(onClose).toHaveBeenCalled();
  });

  it("Datei auswählen wählt die Quelle dokument, Zurück führt ins Hauptmenü", async () => {
    const { pickDocument } = setup();
    await userEvent.click(screen.getByRole("menuitem", { name: "Datei" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Zurück" }));
    expect(screen.getByRole("menuitem", { name: "Kamera" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Datei" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Datei auswählen" }));
    expect(pickDocument).toHaveBeenCalledWith("dokument");
  });

  it("schließt mit Esc und beim Tippen daneben", async () => {
    const { onClose } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
