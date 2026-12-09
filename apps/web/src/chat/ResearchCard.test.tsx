import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockApi } from "../test/api-mock";
import { ChatSendContext } from "./ChatSend";
import { ResearchCard, type ResearchCardData } from "./ResearchCard";

const data: ResearchCardData = {
  proposalId: "r1",
  auftrag: "Geschenkideen Garten",
  art: "suche",
  url: null,
  foreignText: false,
};

const proposal = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  kind: "research",
  status: "open",
  payload: {},
  result: null,
  expired: false,
  ...over,
});

const done = {
  status: "done",
  result: {
    zusammenfassung: "Drei Ideen gefunden.",
    quellen: [
      { titel: "Gartenblog", url: "https://garten.example/ideen" },
      { titel: "Böse", url: "javascript:alert(1)" },
    ],
    produkte: [
      {
        name: "Gießkanne",
        preis: 19.9,
        waehrung: "EUR",
        haendler: "Shop",
        url: "https://shop.example/k",
      },
    ],
    abgerufenAm: "2026-11-12",
  },
};

describe("Karte: Recherche", () => {
  it("zeigt den Auftrag wörtlich und startet erst nach dem Klick", async () => {
    const m = mockApi({
      "GET /api/proposals/r1": proposal(),
      "POST /api/proposals/r1/accept": {
        status: "accepted",
        result: { status: "running" },
        repeated: false,
      },
    });
    render(<ResearchCard data={data} />);
    const card = screen.getByRole("region", { name: "Vorschlag: Recherche im Internet" });
    expect(card).toHaveTextContent("Geschenkideen Garten");
    await screen.findByText(/ohne Namen und persönliche Daten/);
    expect(m.sent("POST", "/api/proposals/r1/accept")).toHaveLength(0);
    await userEvent.click(await screen.findByRole("button", { name: "RECHERCHIEREN" }));
    expect(m.sent("POST", "/api/proposals/r1/accept")).toHaveLength(1);
  });

  it("zeigt das Ergebnis mit Preis-Hinweis, Links nur für http(s), und warnt bei Fremdtext", async () => {
    mockApi({ "GET /api/proposals/r1": proposal({ status: "accepted", result: done }) });
    render(<ResearchCard data={{ ...data, foreignText: true }} />);
    const card = await screen.findByRole("region", { name: "Vorschlag: Recherche im Internet" });
    await waitFor(() => expect(card).toHaveTextContent("Drei Ideen gefunden."));
    expect(card).toHaveTextContent("fremder Text");
    expect(card).toHaveTextContent("19,90 €");
    expect(card).toHaveTextContent("Preise Stand 2026-11-12, nicht verbindlich");
    const links = Array.from(card.querySelectorAll("a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://shop.example/k",
      "https://garten.example/ideen",
    ]);
    for (const a of links) expect(a).toHaveAttribute("rel", "noopener noreferrer");
    expect(card.querySelector("img")).toBeNull();
  });

  it("gibt das Ergebnis nach dem eigenen Klick einmal an die Assistentin", async () => {
    let status = "open";
    mockApi({
      "GET /api/proposals/r1": () =>
        proposal({
          status: status === "open" ? "open" : "accepted",
          result: status === "open" ? null : done,
        }),
      // Der Nachbau ist nach dem Klick sofort fertig; so liefert das Neuladen nach dem Annehmen das Ergebnis
      "POST /api/proposals/r1/accept": () => {
        status = "done";
        return { status: "accepted", result: { status: "running" }, repeated: false };
      },
    });
    const send = vi.fn(() => true);
    render(
      <ChatSendContext.Provider value={send}>
        <ResearchCard data={data} />
      </ChatSendContext.Provider>,
    );
    await screen.findByText(/ohne Namen und persönliche Daten/);
    await userEvent.click(await screen.findByRole("button", { name: "RECHERCHIEREN" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("[Recherche fertig: r1]"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sendet nichts, wenn die Karte nur aus dem Verlauf geladen wird", async () => {
    mockApi({ "GET /api/proposals/r1": proposal({ status: "accepted", result: done }) });
    const send = vi.fn(() => true);
    render(
      <ChatSendContext.Provider value={send}>
        <ResearchCard data={data} />
      </ChatSendContext.Provider>,
    );
    await screen.findByText(/Drei Ideen gefunden/);
    expect(send).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler ehrlich", async () => {
    mockApi({
      "GET /api/proposals/r1": proposal({
        status: "accepted",
        result: {
          status: "error",
          error: "Die Seite lässt automatische Abrufe nicht zu (Bot-Schutz).",
        },
      }),
    });
    render(<ResearchCard data={data} />);
    expect(await screen.findByText(/Bot-Schutz/)).toBeInTheDocument();
  });
});
