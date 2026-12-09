import { describe, expect, it } from "vitest";
import { addMonths, isIsoDate, nextOccurrence, timeIn, todayIn, zonedTime } from "./time.js";

describe("Zeit", () => {
  it("rechnet 'heute' in Berliner Zeit", () => {
    // 23:30 UTC am 31.12. ist in Berlin schon der 01.01.
    expect(todayIn("Europe/Berlin", new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });

  it("kappt Monatsende und kehrt zum Ankertag zurück", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(nextOccurrence("2026-02-28", { freq: "monthly", interval: 1, anchorDay: 31 })).toBe(
      "2026-03-31",
    );
  });

  it("rechnet Wiederholungen ab dem Fälligkeitsdatum", () => {
    expect(nextOccurrence("2026-11-09", { freq: "weekly", interval: 2 })).toBe("2026-11-23");
    expect(nextOccurrence("2028-02-29", { freq: "yearly", interval: 1 })).toBe("2029-02-28");
  });

  it("prüft Datumsformat", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-02-28")).toBe(true);
  });
});

describe("Wochenrechnung", () => {
  it("ISO-Wochen: Schlüssel, Bereich und Jahreswechsel", async () => {
    const { weekKeyOf, weekRange, isoWeekday, daysBetween } = await import("./time.js");
    expect(weekKeyOf("2026-11-10")).toBe("2026-W46"); // Dienstag
    expect(weekKeyOf("2026-11-09")).toBe("2026-W46"); // Montag
    expect(weekKeyOf("2026-11-15")).toBe("2026-W46"); // Sonntag
    expect(weekRange("2026-W46")).toEqual({
      start: "2026-11-09",
      end: "2026-11-15",
      weekNumber: 46,
    });
    expect(weekKeyOf("2027-01-01")).toBe("2026-W53"); // gehört noch zu 2026
    expect(weekRange("2026-W53").end).toBe("2027-01-03");
    expect(weekKeyOf("2024-12-30")).toBe("2025-W01");
    expect(isoWeekday("2026-11-15")).toBe(6);
    expect(daysBetween("2026-11-09", "2026-11-12")).toBe(3);
  });
});

describe("Ortszeit und Sommerzeit", () => {
  it("findet den Zeitpunkt zu Datum und Uhrzeit in Berlin (Winter und Sommer)", () => {
    expect(zonedTime("2027-01-15", "07:30", "Europe/Berlin").toISOString()).toBe(
      "2027-01-15T06:30:00.000Z",
    );
    expect(zonedTime("2027-07-15", "07:30", "Europe/Berlin").toISOString()).toBe(
      "2027-07-15T05:30:00.000Z",
    );
  });

  it("Umstellung im Frühjahr (28.03.2027): 02:30 gibt es nicht und wird zu 03:30 Sommerzeit", () => {
    expect(zonedTime("2027-03-28", "01:30", "Europe/Berlin").toISOString()).toBe(
      "2027-03-28T00:30:00.000Z",
    );
    expect(zonedTime("2027-03-28", "02:30", "Europe/Berlin").toISOString()).toBe(
      "2027-03-28T01:30:00.000Z",
    );
    expect(zonedTime("2027-03-28", "07:30", "Europe/Berlin").toISOString()).toBe(
      "2027-03-28T05:30:00.000Z",
    );
  });

  it("Umstellung im Herbst (31.10.2027): doppelte 02:30 gilt beim ersten Mal", () => {
    expect(zonedTime("2027-10-31", "02:30", "Europe/Berlin").toISOString()).toBe(
      "2027-10-31T00:30:00.000Z",
    );
    expect(zonedTime("2027-10-31", "07:30", "Europe/Berlin").toISOString()).toBe(
      "2027-10-31T06:30:00.000Z",
    );
  });

  it("liest die Uhrzeit in der Zeitzone", () => {
    expect(timeIn("Europe/Berlin", new Date("2027-03-28T01:30:00Z"))).toBe("03:30");
    expect(timeIn("Europe/Berlin", new Date("2027-01-15T23:05:00Z"))).toBe("00:05");
  });
});
