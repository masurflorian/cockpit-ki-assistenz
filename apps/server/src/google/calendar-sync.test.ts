import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { googleEventMap } from "../db/schema.js";
import { testApp } from "../test-helpers.js";
import { fromGoogle, toGoogle } from "./calendar-sync.js";
import { FakeGoogle } from "./fake.js";

async function connected() {
  const google = new FakeGoogle();
  const ctx = await testApp({ google });
  const { url } = await (await ctx.app.request("/api/google/connect", { method: "POST" })).json();
  const state = new URL(url).searchParams.get("state");
  await ctx.app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
  const cockpit = () => [...google.calendars].find(([, c]) => c.summary === "Cockpit")?.[1];
  return { ...ctx, google, cockpit };
}

describe("Kalender-Abgleich: Cockpit → Google", () => {
  it("legt den Kalender „Cockpit“ an und überträgt Termine korrekt, ein zweiter Lauf ändert nichts", async () => {
    const { services, google, cockpit, db } = await connected();
    services.events.create({
      title: "Zahnarzt",
      startDate: "2026-11-12",
      startTime: "09:30",
      endTime: "10:15",
      location: "Musterstadt",
      notes: "Kontrolle",
    });
    services.events.create({
      title: "Urlaub",
      startDate: "2026-12-20",
      endDate: "2026-12-22",
      allDay: true,
    });
    services.events.create({
      title: "Squash",
      startDate: "2026-11-05",
      startTime: "19:00",
      recurrence: { freq: "weekly", interval: 1 },
    });

    const r = await services.calendarSync.run();
    expect(r).toMatchObject({ created: 3, updated: 0, deleted: 0 });
    const events = [...(cockpit()?.events.values() ?? [])];
    expect(events).toHaveLength(3);
    const zahnarzt = events.find((e) => e.summary === "Zahnarzt");
    expect(zahnarzt).toMatchObject({
      location: "Musterstadt",
      description: "Kontrolle",
      start: { dateTime: "2026-11-12T09:30:00", timeZone: "Europe/Berlin" },
      end: { dateTime: "2026-11-12T10:15:00", timeZone: "Europe/Berlin" },
    });
    expect(events.find((e) => e.summary === "Urlaub")).toMatchObject({
      start: { date: "2026-12-20" },
      end: { date: "2026-12-23" },
    }); // Ende ist bei Google exklusiv
    expect(events.find((e) => e.summary === "Squash")).toMatchObject({
      recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=1"],
      end: { dateTime: "2026-11-05T20:00:00" }, // ohne Ende: eine Stunde
    });
    expect(db.select().from(googleEventMap).all()).toHaveLength(3);

    const before = google.calls.length;
    const again = await services.calendarSync.run();
    expect(again).toMatchObject({ created: 0, updated: 0, deleted: 0 });
    expect(
      google.calls
        .slice(before)
        .some((c) => c.startsWith("POST") || c.startsWith("PUT") || c.startsWith("DELETE")),
    ).toBe(false);
  });

  it("überträgt Änderungen und Löschungen, legt in Google gelöschte Termine neu an", async () => {
    const { services, google, cockpit } = await connected();
    const { event } = services.events.create({
      title: "Zahnarzt",
      startDate: "2026-11-12",
      startTime: "09:30",
    });
    await services.calendarSync.run();

    services.events.update(event.id, { title: "Zahnarzt Dr. Beispiel", startTime: "10:00" });
    expect(await services.calendarSync.run()).toMatchObject({ updated: 1 });
    expect([...(cockpit()?.events.values() ?? [])][0]).toMatchObject({
      summary: "Zahnarzt Dr. Beispiel",
      start: { dateTime: "2026-11-12T10:00:00" },
    });

    cockpit()?.events.clear(); // jemand löscht den Termin direkt in Google
    services.events.update(event.id, { location: "Musterstadt" });
    expect(await services.calendarSync.run()).toMatchObject({ created: 1 });
    expect([...(cockpit()?.events.values() ?? [])]).toHaveLength(1);

    services.events.remove(event.id);
    expect(await services.calendarSync.run()).toMatchObject({ deleted: 1 });
    expect(cockpit()?.events.size).toBe(0);
    void google;
  });

  it("Rückgängig eines Löschens stellt den Termin auch in Google wieder her", async () => {
    const { services, cockpit } = await connected();
    const { event } = services.events.create({
      title: "Zahnarzt",
      startDate: "2026-11-12",
      startTime: "09:30",
    });
    await services.calendarSync.run();
    const del = services.events.remove(event.id);
    const log = services.activity.record({
      tool: "termin_loeschen",
      category: "destruktiv",
      input: {},
      approval: "bestaetigt",
      summary: "x",
      changes: del.changes,
    });
    await services.calendarSync.run();
    expect(cockpit()?.events.size).toBe(0);
    services.activity.undo(log);
    await services.calendarSync.run();
    expect(cockpit()?.events.size).toBe(1);
  });
});

describe("Kalender-Abgleich: andere Google-Kalender lesen", () => {
  // Die Termine liegen im November 2026; der Abgleich liest nur ein Fenster um „heute“. Nur das Datum festlegen, Zeitgeber laufen normal.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("zeigt Termine anderer Kalender nur lesbar an und entfernt verschwundene", async () => {
    const { services, google, app } = await connected();
    const primary = google.calendars.get("primary");
    primary?.events.set("g1", {
      id: "g1",
      summary: "Elternabend",
      location: "Schule",
      start: { dateTime: "2026-11-12T18:00:00+01:00" },
      end: { dateTime: "2026-11-12T19:30:00+01:00" },
    });
    primary?.events.set("g2", {
      id: "g2",
      summary: "Feiertag",
      start: { date: "2026-11-20" },
      end: { date: "2026-11-22" },
    });
    primary?.events.set("g3", {
      id: "g3",
      summary: "Nachts",
      start: { dateTime: "2026-11-13T22:00:00+01:00" },
      end: { dateTime: "2026-11-14T01:00:00+01:00" },
    });

    const r = await services.calendarSync.run();
    expect(r).toMatchObject({ calendarsRead: 1, eventsRead: 3 });
    const list = services.events.list("2026-11-01", "2026-11-30");
    expect(list.find((e) => e.title === "Elternabend")).toMatchObject({
      date: "2026-11-12",
      startTime: "18:00",
      endTime: "19:30",
      source: "google",
      externalCalendar: "Hauptkalender",
      location: "Schule",
    });
    expect(list.find((e) => e.title === "Feiertag")).toMatchObject({
      allDay: true,
      date: "2026-11-20",
      endDate: "2026-11-21",
    });
    expect(list.find((e) => e.title === "Nachts")).toMatchObject({
      startTime: "22:00",
      endTime: "23:59",
    });

    // nur lesbar: Ändern/Löschen über die API wird abgelehnt
    const id = list.find((e) => e.title === "Elternabend")?.eventId;
    const patch = await app.request(`/api/termine/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "x" }),
    });
    expect(patch.status).toBe(409);
    expect((await app.request(`/api/termine/${id}`, { method: "DELETE" })).status).toBe(409);

    // in Google gelöscht/geändert → bei uns nachgezogen, nichts doppelt
    primary?.events.delete("g2");
    primary?.events.set("g1", {
      id: "g1",
      summary: "Elternabend (verlegt)",
      start: { dateTime: "2026-11-12T19:00:00+01:00" },
      end: { dateTime: "2026-11-12T20:00:00+01:00" },
    });
    await services.calendarSync.run();
    const after = services.events.list("2026-11-01", "2026-11-30");
    expect(
      after
        .filter((e) => e.source === "google")
        .map((e) => e.title)
        .sort(),
    ).toEqual(["Elternabend (verlegt)", "Nachts"]);

    // Kalender nicht mehr vorhanden → seine Termine verschwinden
    google.calendars.delete("primary");
    await services.calendarSync.run();
    expect(
      services.events.list("2026-11-01", "2026-11-30").filter((e) => e.source === "google"),
    ).toEqual([]);
  });

  it("übernimmt ohne Auswahl nur den Hauptkalender; die Auswahl schaltet weitere an und wieder aus", async () => {
    const { services, google, app } = await connected();
    google.calendars.get("primary")?.events.set("a", {
      id: "a",
      summary: "Privat",
      start: { date: "2026-11-12" },
      end: { date: "2026-11-13" },
    });
    google.calendars.set("arbeit", {
      summary: "Arbeit",
      events: new Map([
        [
          "w",
          {
            id: "w",
            summary: "Meeting",
            start: { dateTime: "2026-11-12T10:00:00+01:00" },
            end: { dateTime: "2026-11-12T11:00:00+01:00" },
          },
        ],
      ]),
    });
    const titles = () =>
      services.events
        .list("2026-11-01", "2026-11-30")
        .filter((e) => e.source === "google")
        .map((e) => e.title)
        .sort();

    await services.calendarSync.run();
    expect(titles()).toEqual(["Privat"]); // Standard: nur der Hauptkalender

    const list = await (await app.request("/api/google/kalender")).json();
    expect(list).toEqual([
      { id: "primary", name: "Hauptkalender", enabled: true, primary: true },
      { id: "arbeit", name: "Arbeit", enabled: false, primary: false },
    ]); // „Cockpit“ taucht nie auf

    const patch = (id: string, enabled: boolean) =>
      app.request(`/api/google/kalender/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
    await patch("arbeit", true);
    expect(titles()).toEqual(["Meeting", "Privat"]);
    await patch("primary", false);
    expect(titles()).toEqual(["Meeting"]); // abgewählte Termine verschwinden sofort
    expect((await patch("gibtsnicht", true)).status).toBe(404);
    expect((await app.request("/api/google/kalender/arbeit", { method: "PATCH" })).status).toBe(
      400,
    );
  });

  it("holt Termine des Cockpit-Kalenders nicht zurück (kein Doppeln)", async () => {
    const { services } = await connected();
    services.events.create({ title: "Zahnarzt", startDate: "2026-11-12", startTime: "09:30" });
    await services.calendarSync.run();
    await services.calendarSync.run();
    expect(services.events.list("2026-11-01", "2026-11-30")).toHaveLength(1);
  });
});

describe("Kalender-Abgleich: Fehler und Zustand", () => {
  it("ohne Verbindung wird übersprungen; Fehler werden gemerkt und beim nächsten Erfolg gelöscht", async () => {
    const lonely = await testApp({ google: new FakeGoogle() });
    expect((await lonely.services.calendarSync.run()).skipped).toContain("nicht verbunden");

    const { services, google, app } = await connected();
    services.events.create({ title: "Zahnarzt", startDate: "2026-11-12", startTime: "09:30" });
    google.failNext.set("GET /calendar/v3/users/me/calendarList", 500);
    await expect(services.calendarSync.run()).rejects.toThrow();
    let status = await (await app.request("/api/google/status")).json();
    expect(status.calendar.lastError).toBeTruthy();

    await services.calendarSync.run();
    status = await (await app.request("/api/google/status")).json();
    expect(status.calendar).toMatchObject({ lastError: null });
    expect(status.calendar.lastSyncAt).toBeTruthy();
    expect(status.calendar.calendarId).toBeTruthy();
  });

  it("gleichzeitige Läufe teilen sich einen Durchlauf", async () => {
    const { services, google } = await connected();
    services.events.create({ title: "Zahnarzt", startDate: "2026-11-12", startTime: "09:30" });
    await Promise.all([services.calendarSync.run(), services.calendarSync.run()]);
    expect(google.calls.filter((c) => c === "POST /calendar/v3/calendars")).toHaveLength(1);
  });
});

describe("Umwandlung", () => {
  it("Wiederholungen werden korrekt als RRULE übertragen", () => {
    const base = {
      id: "1",
      title: "x",
      notes: null,
      location: null,
      startDate: "2026-01-31",
      endDate: "2026-01-31",
      allDay: true,
      startTime: null,
      endTime: null,
      source: "manuell",
      externalCalendar: null,
      createdAt: "",
      updatedAt: "",
    };
    expect(
      toGoogle(
        { ...base, recurrence: { freq: "monthly", interval: 1, anchorDay: 31 } },
        "Europe/Berlin",
      ).recurrence,
    ).toEqual(["RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1"]);
    expect(
      toGoogle(
        { ...base, recurrence: { freq: "monthly", interval: 2, anchorDay: 15 } },
        "Europe/Berlin",
      ).recurrence,
    ).toEqual(["RRULE:FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15"]);
    expect(
      toGoogle({ ...base, recurrence: { freq: "yearly", interval: 1 } }, "Europe/Berlin")
        .recurrence,
    ).toEqual(["RRULE:FREQ=YEARLY;INTERVAL=1"]);
  });

  it("rechnet Zeiten in Berliner Ortszeit um, auch bei UTC und Sommerzeit", () => {
    expect(
      fromGoogle(
        {
          id: "a",
          summary: "x",
          start: { dateTime: "2026-07-01T16:00:00Z" },
          end: { dateTime: "2026-07-01T17:00:00Z" },
        },
        "Europe/Berlin",
      ),
    ).toMatchObject({ startDate: "2026-07-01", startTime: "18:00", endTime: "19:00" });
    expect(
      fromGoogle(
        {
          id: "a",
          summary: "x",
          start: { dateTime: "2026-11-01T16:00:00Z" },
          end: { dateTime: "2026-11-01T17:00:00Z" },
        },
        "Europe/Berlin",
      ),
    ).toMatchObject({ startTime: "17:00", endTime: "18:00" });
    expect(
      fromGoogle(
        {
          id: "a",
          status: "cancelled",
          start: { date: "2026-01-01" },
          end: { date: "2026-01-02" },
        },
        "Europe/Berlin",
      ),
    ).toBeNull();
  });
});
