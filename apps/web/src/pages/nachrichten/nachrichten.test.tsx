import type { NewsItem } from "@cockpit/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../../test/api-mock";
import { NachrichtenEinstellungen } from "../ich/NachrichtenEinstellungen";
import { ago, Nachrichten } from "./Nachrichten";

// Nur erfundene Meldungen
const item = (o: Partial<NewsItem> = {}): NewsItem => ({
  id: "n1",
  title: "Erfundene Meldung eins",
  teaser: "Ein erfundener Anriss.",
  topline: null,
  date: new Date(Date.now() - 5 * 60_000).toISOString(),
  url: "https://www.tagesschau.de/inland/n1.html",
  ressort: "inland",
  breaking: false,
  image: null,
  saved: false,
  ...o,
});
const status = { lastOkAt: null, lastError: null, hasData: true };
const settings = { topics: ["inland", "ausland"], region: null, homeCount: 4 };

describe("Nachrichten", () => {
  it("Zeit seit der Meldung", () => {
    const now = Date.parse("2026-11-18T12:00:00Z");
    expect(ago("2026-11-18T11:55:00Z", now)).toBe("vor 5 Min.");
    expect(ago("2026-11-18T09:00:00Z", now)).toBe("vor 3 Std.");
  });

  it("holt beim Öffnen, öffnet Artikel extern, merkt und wechselt die Rubrik", async () => {
    const api = mockApi({
      "POST /api/nachrichten/aktualisieren": status,
      "GET /api/nachrichten": { items: [item()], status },
      "GET /api/nachrichten/einstellungen": settings,
      "PUT /api/nachrichten/n1/merken": item({ saved: true }),
    });
    render(<Nachrichten />);
    const link = await screen.findByRole("link", { name: /Erfundene Meldung eins/ });
    expect(link).toHaveAttribute("href", "https://www.tagesschau.de/inland/n1.html");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(api.sent("POST", "/api/nachrichten/aktualisieren")).toHaveLength(1);
    // Regional erscheint erst mit gewähltem Bundesland, Sport nie
    expect(screen.queryByRole("button", { name: "Regional" })).toBeNull();
    expect(screen.queryByText("Sport")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Merken" }));
    expect(api.sent("PUT", "/api/nachrichten/n1/merken")).toHaveLength(1);
    expect(await screen.findByRole("button", { name: "Nicht mehr merken" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Inland" }));
    expect(api.calls.some((c) => c.path === "/api/nachrichten")).toBe(true);
  });

  it("leere Rubrik „Gemerkt“ erklärt, was zu tun ist", async () => {
    mockApi({
      "POST /api/nachrichten/aktualisieren": status,
      "GET /api/nachrichten": { items: [], status },
      "GET /api/nachrichten/einstellungen": settings,
    });
    render(<Nachrichten />);
    await userEvent.click(await screen.findByRole("button", { name: "Gemerkt" }));
    expect(await screen.findByText(/Noch nichts gemerkt/)).toBeInTheDocument();
  });
});

describe("Ich › Nachrichten", () => {
  it("speichert Bundesland und Themen", async () => {
    const api = mockApi({
      "GET /api/nachrichten/einstellungen": settings,
      "PUT /api/nachrichten/einstellungen": settings,
    });
    render(<NachrichtenEinstellungen />);
    await userEvent.selectOptions(await screen.findByLabelText(/Bundesland/), "9");
    const sent = api.sent("PUT", "/api/nachrichten/einstellungen");
    expect(sent.at(-1)?.body).toMatchObject({ region: 9 });
    await userEvent.click(screen.getByRole("checkbox", { name: "Wissen" }));
    expect(api.sent("PUT", "/api/nachrichten/einstellungen").at(-1)?.body).toMatchObject({
      topics: ["inland", "ausland", "wissen"],
    });
  });
});
