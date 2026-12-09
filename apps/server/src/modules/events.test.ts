import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { findOverlaps } from "./events.js";

const timed = (title: string, startDate: string, startTime: string, endTime?: string) => ({
  title,
  startDate,
  startTime,
  ...(endTime ? { endTime } : {}),
});

describe("Kalender", () => {
  it("legt Termine mit Uhrzeit und ganztägige an und prüft die Zeiten", async () => {
    const { services } = await testApp();
    const ev = services.events;
    const a = ev.create(timed("Zahnarzt", "2026-11-12", "09:30", "10:15")).event;
    expect(a).toMatchObject({
      allDay: false,
      startTime: "09:30",
      endTime: "10:15",
      endDate: "2026-11-12",
    });
    const b = ev.create({
      title: "Urlaub",
      startDate: "2026-12-20",
      endDate: "2026-12-27",
      allDay: true,
      startTime: "08:00",
    }).event;
    expect(b).toMatchObject({ allDay: true, endDate: "2026-12-27", startTime: null });

    expect(() => ev.create({ title: "Ohne Zeit", startDate: "2026-11-12" })).toThrow(
      /Uhrzeit fehlt/,
    );
    expect(() => ev.create(timed("Verkehrt", "2026-11-12", "10:00", "09:00"))).toThrow(
      /nach dem Beginn/,
    );
    expect(() => ev.create(timed("Datum", "2026-13-40", "10:00"))).toThrow(/Ungültiges Datum/);
    expect(() =>
      ev.create({
        title: "Rückwärts",
        startDate: "2026-12-10",
        endDate: "2026-12-09",
        allDay: true,
      }),
    ).toThrow(/Ende liegt vor/);
  });

  it("listet nach Zeit sortiert, ganztägig zuerst, mehrtägige in jedem überlappenden Zeitraum", async () => {
    const { services } = await testApp();
    const ev = services.events;
    ev.create(timed("Squash", "2026-11-12", "19:00"));
    ev.create(timed("Zahnarzt", "2026-11-12", "09:30"));
    ev.create({ title: "Geburtstag", startDate: "2026-11-12", allDay: true });
    ev.create({ title: "Urlaub", startDate: "2026-11-10", endDate: "2026-11-14", allDay: true });

    expect(ev.list("2026-11-12", "2026-11-12").map((o) => o.title)).toEqual([
      "Urlaub", // begann am 10., läuft noch
      "Geburtstag",
      "Zahnarzt",
      "Squash",
    ]);
    expect(ev.list("2026-11-15", "2026-11-20")).toEqual([]);
    expect(() => ev.list("2026-11-20", "2026-11-10")).toThrow(/Zeitraum/);
  });

  it("berechnet Wiederholungen beim Anzeigen (wöchentlich, monatlicher Ankertag, jährlich)", async () => {
    const { services } = await testApp();
    const ev = services.events;
    ev.create({
      ...timed("Squash", "2026-11-05", "19:00"),
      recurrence: { freq: "weekly", interval: 1 },
    });
    expect(ev.list("2026-11-01", "2026-11-30").map((o) => o.date)).toEqual([
      "2026-11-05",
      "2026-11-12",
      "2026-11-19",
      "2026-11-26",
    ]);
    ev.create({
      title: "Miete",
      startDate: "2026-01-31",
      allDay: true,
      recurrence: { freq: "monthly", interval: 1 },
    });
    expect(ev.list("2026-02-01", "2026-03-31").map((o) => o.date)).toEqual([
      "2026-02-28",
      "2026-03-31",
    ]);
    ev.create({
      title: "Geburtstag Mama",
      startDate: "2020-05-14",
      allDay: true,
      recurrence: { freq: "yearly", interval: 1 },
    });
    expect(
      ev
        .list("2027-05-01", "2027-05-31")
        .filter((o) => o.title.startsWith("Geburtstag"))
        .map((o) => o.date),
    ).toEqual(["2027-05-14"]);
    expect(ev.list("2026-11-12", "2026-11-12")[0]).toMatchObject({ recurring: true });
  });

  it("weist auf Überschneidungen hin, ohne zu blockieren; ganztägige zählen nicht", async () => {
    const { services } = await testApp();
    const ev = services.events;
    ev.create(timed("Zahnarzt", "2026-11-12", "09:30", "10:30"));
    ev.create({ title: "Geburtstag", startDate: "2026-11-12", allDay: true });
    const r = ev.create(timed("Telefonat", "2026-11-12", "10:00"));
    expect(r.conflicts.map((c) => c.title)).toEqual(["Zahnarzt"]);
    expect(ev.create(timed("Danach", "2026-11-12", "10:30")).conflicts.map((c) => c.title)).toEqual(
      ["Telefonat"],
    ); // ohne Ende: 1 Stunde → 10:30–11:30 trifft 10:00–11:00
    expect(ev.create(timed("Später", "2026-11-12", "13:00", "14:00")).conflicts).toEqual([]);
    const pairs = findOverlaps(ev.list("2026-11-12", "2026-11-12"));
    expect(pairs.map(([a, b]) => [a.title, b.title].sort().join("/"))).toContain(
      "Telefonat/Zahnarzt",
    );
  });

  it("ändert Termine (Länge bleibt beim Verschieben) und Rückgängig stellt alles wieder her", async () => {
    const { services } = await testApp();
    const { event, changes } = services.events.create({
      title: "Urlaub",
      startDate: "2026-12-20",
      endDate: "2026-12-27",
      allDay: true,
    });
    const moved = services.events.update(event.id, { startDate: "2026-12-27" });
    expect(moved.event).toMatchObject({ startDate: "2026-12-27", endDate: "2027-01-03" });
    expect(() => services.events.update(event.id, { allDay: false })).toThrow(/Uhrzeit fehlt/);
    const fixed = services.events.update(event.id, { allDay: false, startTime: "08:00" });
    expect(fixed.event).toMatchObject({ allDay: false, endDate: "2026-12-27" });

    // Löschen und Rückgängig
    const del = services.events.remove(event.id);
    expect(services.events.list("2026-12-01", "2027-01-31")).toEqual([]);
    const log = services.activity.record({
      tool: "termin_loeschen",
      category: "destruktiv",
      input: {},
      approval: "bestaetigt",
      summary: "x",
      changes: del.changes,
    });
    services.activity.undo(log);
    expect(services.events.get(event.id).title).toBe("Urlaub");
    void changes;
  });

  it("aus Google gelesene Termine sind nur lesbar", async () => {
    const { services } = await testApp();
    const { event } = services.events.create(timed("Familie", "2026-11-12", "18:00"), "google");
    expect(() => services.events.update(event.id, { title: "Neu" })).toThrow(/nur lesbar/);
    expect(() => services.events.remove(event.id)).toThrow(/nur lesbar/);
    expect(services.events.list("2026-11-12", "2026-11-12")).toHaveLength(1);
  });
});
