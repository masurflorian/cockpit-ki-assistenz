import type { Document } from "@cockpit/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatActionsContext } from "../context";
import { mockApi } from "../test/api-mock";
import { DocumentAttachCard, ResultCards } from "./DocumentAttachCard";

const doc = (over: Partial<Document> = {}): Document => ({
  id: "d1",
  name: "scan",
  category: "sonstiges",
  area: "sonstiges",
  taxRelevant: false,
  private: false,
  pageCount: 2,
  sizeBytes: 1000,
  readStatus: "gelesen",
  readError: null,
  suggestion: null,
  createdAt: "2026-11-11T08:00:00.000Z",
  ...over,
});

const withActions = (ui: React.ReactNode, open = vi.fn()) =>
  render(
    <ChatActionsContext.Provider
      value={{ ask: () => undefined, open, pickDocument: () => undefined }}
    >
      {ui}
    </ChatActionsContext.Provider>,
  );

describe("Dokument im Chat", () => {
  it("zeigt den Lese-Fortschritt", async () => {
    mockApi({ "GET /api/dokumente/d1": doc({ readStatus: "liest" }) });
    withActions(<DocumentAttachCard id="d1" />);
    expect(await screen.findByText(/Ich lese „scan“/)).toBeInTheDocument();
  });

  it("zeigt den Vorschlag: Übernehmen setzt Name und Kategorie, Prüfen öffnet das Dokument", async () => {
    const suggestion = {
      name: "2025-03-01 Vertrag Beispiel Mobilfunk",
      category: "vertrag" as const,
      art: "Vertrag",
      sender: "Beispiel Mobilfunk",
      date: "2025-03-01",
      missing: [],
    };
    const api = mockApi({
      "GET /api/dokumente/d1": () => doc({ suggestion }),
      "PATCH /api/dokumente/d1": doc(),
    });
    const open = vi.fn();
    withActions(<DocumentAttachCard id="d1" />, open);
    expect(await screen.findByText("2025-03-01 Vertrag Beispiel Mobilfunk")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    await waitFor(() => expect(api.sent("PATCH", "/api/dokumente/d1")).toHaveLength(1));
    expect(api.sent("PATCH", "/api/dokumente/d1")[0]?.body).toEqual({
      name: "2025-03-01 Vertrag Beispiel Mobilfunk",
      category: "vertrag",
    });

    await userEvent.click(screen.getByRole("button", { name: "Prüfen" }));
    expect(open).toHaveBeenCalledWith("/dokument/d1");
  });

  it("Fehler beim Lesen bleibt sichtbar", async () => {
    mockApi({
      "GET /api/dokumente/d1": doc({
        readStatus: "fehler",
        readError: "Texterkennung fehlgeschlagen: x",
      }),
    });
    withActions(<DocumentAttachCard id="d1" />);
    expect(await screen.findByText(/Texterkennung fehlgeschlagen/)).toBeInTheDocument();
  });

  it("Dokumentkarten in Antworten öffnen das Dokument, Verträge die Vertragsseite", async () => {
    const open = vi.fn();
    withActions(
      <>
        <ResultCards
          tool="dokumente_suchen"
          output={[
            { id: "d9", name: "Haftpflicht", bereich: "versicherung", seiten: 3, privat: true },
          ]}
        />
        <ResultCards
          tool="vertraege_auflisten"
          output={[{ id: "c1", anbieter: "Stadtwerke", kuendigenBis: "2026-11-28" }]}
        />
      </>,
      open,
    );
    expect(screen.getByText(/Versicherung · 3 S\. · privat/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Haftpflicht/ }));
    expect(open).toHaveBeenCalledWith("/dokument/d9");
    expect(screen.getByText(/kündigen bis 28.11.2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Stadtwerke/ }));
    expect(open).toHaveBeenCalledWith("/vertrag/c1");
  });
});
