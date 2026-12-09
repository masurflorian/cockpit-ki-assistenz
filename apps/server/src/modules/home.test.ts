import { describe, expect, it } from "vitest";
import { addDays, todayIn } from "../lib/time.js";
import { testApp } from "../test-helpers.js";

// Nur erfundene Daten

describe("GET /api/home", () => {
  it("Zeitleiste, Kacheln und Tageswechsel", async () => {
    const t = await testApp();
    const s = t.services;
    const today = todayIn(s.timeZone);
    s.events.create({
      title: "Zahnarzt (erfunden)",
      startDate: today,
      startTime: "10:30",
      endTime: "11:00",
    });
    s.events.create({ title: "Geburtstag (erfunden)", startDate: today, allDay: true });
    s.cookbook.addMeal({ date: today, dish: "Erfundene Nudeln" });
    s.cookbook.addMeal({ date: addDays(today, 1), dish: "Morgen-Suppe" });
    s.todos.create({ title: "Erfundenes Todo" });
    s.shopping.add([{ name: "Erfundene Milch" }]);

    const home = await (await t.app.request("/api/home")).json();
    expect(home.date).toBe(today);
    expect(home.timeline.map((i: { title: string }) => i.title)).toEqual([
      "Geburtstag (erfunden)",
      "Zahnarzt (erfunden)",
      "Erfundene Nudeln",
    ]);
    expect(home.timeline[0].label).toBe("ganztägig");
    expect(home.timeline[1].label).toBe("10:30");
    expect(home.tiles).toEqual({
      buero: { unread: 0, deadlines: 0 },
      essen: { open: 1 },
      listen: { open: 1 },
    });
    expect(home.aktuell).toEqual([]);

    const morgen = await (await t.app.request(`/api/home?tag=${addDays(today, 1)}`)).json();
    expect(morgen.timeline.map((i: { title: string }) => i.title)).toEqual(["Morgen-Suppe"]);
    expect((await t.app.request("/api/home?tag=morgen")).status).toBe(400);
  });

  it("Aktuell: Vertragsfrist und höchstens vier Einträge", async () => {
    const t = await testApp();
    const today = todayIn(t.services.timeZone);
    for (const [i, d] of [5, 10, 15].entries())
      t.services.contracts.create({
        provider: `Erfundener Anbieter ${i}`,
        cancelByFixed: addDays(today, d),
      });
    const home = await (await t.app.request("/api/home")).json();
    expect(home.aktuell.length).toBeLessThanOrEqual(4);
    expect(home.aktuell[0]).toMatchObject({ kind: "frist" });
    expect(home.tiles.buero.deadlines).toBe(3);
  });
});
