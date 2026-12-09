import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../../test/api-mock";
import { Google } from "./Google";

// Erfundenes Konto und erfundene Kalender
describe("Ich › Google", () => {
  it("verbunden: Konto, Kalender an- und abwählen", async () => {
    let enabled = false;
    const api = mockApi({
      "GET /api/google/status": {
        configured: true,
        connected: true,
        email: "test@example.invalid",
        connectedAt: "2026-11-01T10:00:00Z",
        redirectUri: "",
        calendar: { calendarId: "c", lastSyncAt: null, lastError: null },
      },
      "GET /api/google/kalender": () => [
        { id: "fam", name: "Erfundene Familie", enabled, primary: false },
      ],
      "PATCH /api/google/kalender/fam": ({ body }: { body: { enabled: boolean } }) => {
        enabled = body.enabled;
        return [];
      },
    });
    render(<Google />);
    expect(await screen.findByText("test@example.invalid")).toBeInTheDocument();
    expect(screen.getByText("noch keiner")).toBeInTheDocument();
    const row = await screen.findByRole("button", { name: "Erfundene Familie" });
    expect(row).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(row);
    expect(api.sent("PATCH", "/api/google/kalender/fam")[0]?.body).toEqual({ enabled: true });
    expect(
      await screen.findByRole("button", { name: "Erfundene Familie", pressed: true }),
    ).toBeInTheDocument();
  });

  it("nicht verbunden: Knopf zum Verbinden", async () => {
    mockApi({
      "GET /api/google/status": {
        configured: true,
        connected: false,
        email: null,
        connectedAt: null,
        redirectUri: "",
        calendar: { calendarId: null, lastSyncAt: null, lastError: null },
      },
    });
    render(<Google />);
    expect(await screen.findByRole("button", { name: /Mit Google verbinden/ })).toBeInTheDocument();
  });
});
