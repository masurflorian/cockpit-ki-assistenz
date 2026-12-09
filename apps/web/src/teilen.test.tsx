import { render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Teilen } from "./pages/ich/Teilen";
import { useSharedInbox } from "./sharedInbox";
import { mockApi } from "./test/api-mock";

// Nur erfundene Inhalte
const item = (id: string, kind: "text" | "link" | "datei", more = {}) => ({
  id,
  kind,
  title: `Erfunden ${id}`,
  text: null,
  url: null,
  documentId: null,
  openedAt: null,
  createdAt: "2026-11-19T10:00:00.000Z",
  ...more,
});

describe("Teilen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hängt das neueste Geteilte an den Chat und meldet den Rest", async () => {
    const m = mockApi({
      "GET /api/teilen/offen": [item("a", "datei", { documentId: "d1" }), item("b", "link")],
      "POST /api/teilen/a/geoeffnet": item("a", "datei"),
    });
    const discuss = vi.fn();
    const more = vi.fn();
    renderHook(() => useSharedInbox(discuss, more));
    await waitFor(() => expect(discuss).toHaveBeenCalled());
    expect(discuss.mock.calls[0]?.[0]).toMatchObject({ kind: "dokument", ref: "d1" });
    expect(more).toHaveBeenCalledWith(1);
    expect(m.calls.some((c) => c.path === "/api/teilen/a/geoeffnet")).toBe(true);
  });

  it("zeigt den neuen Schlüssel einmal an", async () => {
    let configured = false;
    mockApi({
      "GET /api/teilen/status": () => ({
        configured,
        createdAt: configured ? "2026-11-19T10:00:00.000Z" : null,
      }),
      "POST /api/teilen/schluessel": () => {
        configured = true;
        return { token: "erfundener-schluessel" };
      },
    });
    render(<Teilen />);
    await userEvent.click(await screen.findByRole("button", { name: "Schlüssel erzeugen" }));
    expect(await screen.findByText("erfundener-schluessel")).toBeInTheDocument();
    expect(screen.getByText(/\/api\/teilen/)).toBeInTheDocument();
  });
});
