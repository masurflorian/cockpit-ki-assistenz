import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../../test/api-mock";
import { Benachrichtigungen } from "./Benachrichtigungen";
import { Gedaechtnis } from "./Gedaechtnis";
import { System } from "./System";
import { Verbrauch } from "./Verbrauch";

// Nur erfundene Werte
const bucket = { requests: 3, inputTokens: 1000, outputTokens: 200, costUsd: 0.05, costMissing: 0 };
const notif = {
  overview: { on: true, time: "07:30" },
  events: { on: true, minutesBefore: 30 },
  deadlines: { on: true, daysBefore: [30, 7, 1], time: "09:00" },
  quiet: { on: true, from: "22:00", to: "07:00" },
  hideContent: false,
  mails: true,
};

describe("Ich-Seiten", () => {
  it("Benachrichtigungen speichern den ganzen Satz", async () => {
    const api = mockApi({
      "GET /api/push/einstellungen": notif,
      "PUT /api/push/einstellungen": { ...notif, hideContent: true },
      "GET /api/push/status": { configured: true, publicKey: "k", devices: [] },
    });
    render(<Benachrichtigungen />);
    await userEvent.click(await screen.findByRole("switch", { name: "Inhalt verbergen" }));
    expect(api.sent("PUT", "/api/push/einstellungen")[0]?.body).toMatchObject({
      hideContent: true,
      mails: true,
    });
  });

  it("Verbrauch, Gedächtnis und System zeigen die Werte", async () => {
    mockApi({
      "GET /api/verbrauch": { today: bucket, month: bucket, total: bucket },
      "GET /api/verbrauch/openrouter": {
        available: true,
        account: { totalCredits: 10, totalUsage: 2, remaining: 8 },
        warn: false,
        warnBelowUsd: 1,
      },
      "GET /api/system": {
        reachableMs: 1,
        backupAt: null,
        restartedAt: "2026-11-18T08:00:00Z",
        google: true,
        diskUsed: 1e9,
        diskTotal: 1e10,
        version: "1.0",
        websearch: false,
      },
      "GET /api/wissen": [
        {
          id: "1",
          slug: "a",
          title: "Erfundene Notiz",
          topic: "Familie",
          bodyMd: "",
          createdAt: "",
          updatedAt: "",
          trashedAt: null,
        },
      ],
      "GET /api/regeln": [{ id: "r", text: "Erfundene Regel", createdAt: "" }],
    });
    const v = render(<Verbrauch />);
    expect(await screen.findByText("8,00 $")).toBeInTheDocument();
    v.unmount();
    const g = render(<Gedaechtnis />);
    expect(await screen.findByText("Erfundene Regel")).toBeInTheDocument();
    expect(screen.getByText("Erfundene Notiz")).toBeInTheDocument();
    g.unmount();
    render(<System />);
    expect(await screen.findByText("1.0")).toBeInTheDocument();
  });
});
