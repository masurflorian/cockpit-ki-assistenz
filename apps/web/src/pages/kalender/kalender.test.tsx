import type { CalendarEvent } from "@cockpit/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../../test/api-mock";
import {
  byDay,
  dayHead,
  monthCells,
  monthTitle,
  shiftMonth,
  sourceLabel,
  timeLong,
} from "./calDates";
import { EventSheet } from "./EventSheet";

// Nur erfundene Termine
const occ = (o: Record<string, unknown>) =>
  ({
    eventId: "e",
    title: "T",
    notes: null,
    location: null,
    date: "2026-11-20",
    endDate: "2026-11-20",
    allDay: false,
    startTime: "09:00",
    endTime: null,
    recurring: false,
    freq: null,
    source: "manuell",
    externalCalendar: null,
    ...o,
  }) as never;

describe("Kalender-Hilfen", () => {
  it("Monatsraster beginnt montags, Leerfelder mit eigenem Schlüssel", () => {
    const cells = monthCells("2026-11"); // 1. November 2026 ist ein Sonntag
    expect(cells.slice(0, 7).map((c) => c.iso)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      "2026-11-01",
    ]);
    expect(new Set(cells.map((c) => c.key)).size).toBe(cells.length);
    expect(cells.at(-1)?.iso).toBe("2026-11-30");
  });

  it("Monate blättern und benennen", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthTitle("2026-11", "2026-11-18")).toBe("November");
    expect(monthTitle("2027-01", "2026-11-18")).toBe("Januar 2027");
    expect(dayHead("2026-11-19", "2026-11-18")).toBe("Do 19.11. · Morgen");
  });

  it("mehrtägige Termine an jedem Tag, ganztägige zuerst", () => {
    const map = byDay([
      occ({ eventId: "a", startTime: "09:00" }),
      occ({ eventId: "b", allDay: true, startTime: null, endDate: "2026-11-22" }),
    ]);
    expect(map.get("2026-11-20")?.map((o) => o.eventId)).toEqual(["b", "a"]);
    expect(map.get("2026-11-22")?.map((o) => o.eventId)).toEqual(["b"]);
  });

  it("Zeit und Quelle im Detail", () => {
    const base = {
      startDate: "2026-11-20",
      endDate: "2026-11-20",
      startTime: "09:00",
      endTime: "10:00",
    };
    expect(timeLong({ ...base, allDay: false })).toBe("09:00 bis 10:00 Uhr");
    expect(timeLong({ ...base, allDay: true, endDate: "2026-11-22" })).toBe("ganztägig bis 22.11.");
    expect(sourceLabel({ source: "google", externalCalendar: "Familie" })).toBe("Google · Familie");
    expect(sourceLabel({ source: "vertrag", externalCalendar: null })).toBe("Aus Vertrag");
  });
});

describe("Termin-Sheet", () => {
  const event: CalendarEvent = {
    id: "e1",
    title: "Erfundener Zahnarzt",
    notes: null,
    location: null,
    startDate: "2026-11-20",
    endDate: "2026-11-20",
    allDay: false,
    startTime: "09:00",
    endTime: null,
    recurrence: null,
    source: "manuell",
    externalCalendar: null,
    createdAt: "",
    updatedAt: "",
  };

  it("anlegen schickt Titel, Tag und Uhrzeit", async () => {
    const api = mockApi({ "POST /api/termine": { event, conflicts: [] } });
    render(<EventSheet date="2026-11-20" onClose={() => undefined} />);
    await userEvent.type(screen.getByPlaceholderText("z. B. Friseur"), "Erfundener Friseur");
    await userEvent.click(screen.getByRole("button", { name: "Termin anlegen" }));
    expect(api.sent("POST", "/api/termine")[0]?.body).toMatchObject({
      title: "Erfundener Friseur",
      startDate: "2026-11-20",
      allDay: false,
      startTime: "10:00",
      endTime: null,
      recurrence: null,
    });
  });

  it("bearbeiten: ganztägig über mehrere Tage, wöchentlich", async () => {
    const api = mockApi({ "PATCH /api/termine/e1": { event, conflicts: [] } });
    render(<EventSheet event={event} date="2026-11-20" onClose={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "ganztägig" }));
    const until = screen.getByLabelText("Bis (bei mehreren Tagen)");
    await userEvent.type(until, "2026-11-22");
    await userEvent.click(screen.getByRole("button", { name: "Woche" }));
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(api.sent("PATCH", "/api/termine/e1")[0]?.body).toMatchObject({
      allDay: true,
      endDate: "2026-11-22",
      startTime: null,
      recurrence: { freq: "weekly", interval: 1 },
    });
  });
});
