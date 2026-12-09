import type { HomeData } from "@cockpit/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../../test/api-mock";
import { Home } from "./Home";

// Nur erfundene Daten
const data = (o: Partial<HomeData> = {}): HomeData => ({
  date: "2026-11-18",
  today: "2026-11-18",
  timeline: [
    {
      id: "e-1",
      kind: "termin",
      label: "ganztägig",
      sort: "00:00",
      title: "Erfundener Geburtstag",
      sub: null,
      href: "/termin/1",
    },
    {
      id: "m-1",
      kind: "essen",
      label: "Abend",
      sort: "18:00",
      title: "Erfundene Nudeln",
      sub: null,
      href: null,
      cooked: false,
    },
  ],
  tiles: { buero: { unread: 3, deadlines: 1 }, essen: { open: 5 }, listen: { open: 2 } },
  aktuell: [
    {
      kind: "frist",
      id: "c1",
      title: "Erfundener Anbieter",
      text: "Kündigung bis 30.11.",
      href: "/vertrag/c1",
    },
  ],
  news: [],
  ...o,
});

describe("Home", () => {
  it("zeigt Zeitleiste, Kacheln und Aktuell; Gekocht und Tageswechsel gehen an den Server", async () => {
    const api = mockApi({
      "GET /api/home": data(),
      "POST /api/wochenplan/1/gekocht": {},
    });
    render(<Home />);
    expect(await screen.findByText("Erfundener Geburtstag")).toBeInTheDocument();
    expect(screen.getByText("Erfundene Nudeln")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("1 Fristen")).toBeInTheDocument();
    expect(screen.getByText("Kündigung bis 30.11.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Gekocht" }));
    expect(api.sent("POST", "/api/wochenplan/1/gekocht")[0]?.body).toEqual({ gekocht: true });
    await userEvent.click(screen.getByRole("button", { name: "Nächster Tag" }));
    expect(api.calls.some((c) => c.path === "/api/home")).toBe(true);
  });

  it("leerer Tag", async () => {
    mockApi({
      "GET /api/home": data({ timeline: [], aktuell: [] }),
    });
    render(<Home />);
    expect(await screen.findByText("Heute steht nichts an.")).toBeInTheDocument();
    expect(screen.queryByText("Aktuell")).toBeNull();
  });
});
