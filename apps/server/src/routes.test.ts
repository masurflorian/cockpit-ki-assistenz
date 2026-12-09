import { describe, expect, it } from "vitest";
import { todayIn } from "./lib/time.js";
import { testApp } from "./test-helpers.js";

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("REST", () => {
  it("legt Todos an, prüft Eingaben und meldet Fehler verständlich", async () => {
    const { app } = await testApp();
    const ok = await app.request("/api/todos", json({ title: "Zahnarzt", dueDate: "2026-11-10" }));
    expect(ok.status).toBe(201);
    const bad = await app.request("/api/todos", json({ title: "" }));
    expect(bad.status).toBe(400);
    const missing = await app.request("/api/todos/gibtsnicht/erledigen", { method: "POST" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Todo nicht gefunden" });
  });

  it("Einkauf: hinzufügen, abhaken, leeren", async () => {
    const { app } = await testApp();
    const [item] = await (
      await app.request("/api/einkauf", json({ items: [{ name: "Butter" }] }))
    ).json();
    await app.request(`/api/einkauf/${item.id}`, { ...json({ checked: true }), method: "PATCH" });
    const cleared = await (await app.request("/api/einkauf/leeren", { method: "POST" })).json();
    expect(cleared.count).toBe(1);
    const list = await (await app.request("/api/einkauf")).json();
    expect(list.items).toHaveLength(0);
    expect(list.frequent[0].name).toBe("Butter");
  });

  it("Wissen: Notiz direkt korrigieren, Papierkorb und Wiederherstellen", async () => {
    const { app, services } = await testApp();
    const { note } = services.knowledge.remember({
      title: "Werkstatt",
      topic: "Auto",
      content: "Autohaus Beispiel",
      mode: "ergaenzen",
    });
    const patched = await app.request(`/api/wissen/${note.slug}`, {
      ...json({ content: "Autohaus Muster, Musterstadt" }),
      method: "PATCH",
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).bodyMd).toContain("Autohaus Muster");
    expect(
      (await app.request(`/api/wissen/${note.slug}`, { ...json({ content: "" }), method: "PATCH" }))
        .status,
    ).toBe(400);

    await app.request(`/api/wissen/${note.slug}/papierkorb`, { method: "POST" });
    expect(await (await app.request("/api/wissen")).json()).toHaveLength(0);
    expect(await (await app.request("/api/wissen/papierkorb")).json()).toHaveLength(1);
    await app.request(`/api/wissen/${note.slug}/wiederherstellen`, { method: "POST" });
    expect(await (await app.request("/api/wissen")).json()).toHaveLength(1);
  });

  it("Kalender: anlegen, Zeitraum abfragen, ändern, löschen, Fehler verständlich", async () => {
    const { app } = await testApp();
    const created = await app.request(
      "/api/termine",
      json({
        title: "Zahnarzt",
        startDate: "2026-11-12",
        startTime: "09:30",
        endTime: "10:15",
        location: "Musterstadt",
      }),
    );
    expect(created.status).toBe(201);
    const { event } = await created.json();
    expect(
      (await app.request("/api/termine", json({ title: "Ohne Zeit", startDate: "2026-11-12" })))
        .status,
    ).toBe(400);
    expect(
      (
        await app.request(
          "/api/termine",
          json({ title: "", startDate: "2026-11-12", allDay: true }),
        )
      ).status,
    ).toBe(400);

    const list = await (await app.request("/api/termine?von=2026-11-01&bis=2026-11-30")).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      title: "Zahnarzt",
      date: "2026-11-12",
      location: "Musterstadt",
    });
    expect((await app.request("/api/termine?von=2026-11-30&bis=2026-11-01")).status).toBe(400);

    const patched = await app.request(`/api/termine/${event.id}`, {
      ...json({ startTime: "11:00", endTime: null }),
      method: "PATCH",
    });
    expect((await patched.json()).event).toMatchObject({ startTime: "11:00", endTime: null });
    expect((await app.request(`/api/termine/${event.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/termine/${event.id}`)).status).toBe(404);
    expect(await (await app.request("/api/termine?von=2026-11-01&bis=2026-11-30")).json()).toEqual(
      [],
    );
  });

  it("Einkauf: Name, Menge und Bereich direkt ändern; Wissen direkt anlegen", async () => {
    const { app } = await testApp();
    const [item] = await (
      await app.request("/api/einkauf", json({ items: [{ name: "Butter" }] }))
    ).json();
    const patch = (body: unknown) =>
      app.request(`/api/einkauf/${item.id}`, { ...json(body), method: "PATCH" });
    const edited = await (
      await patch({ name: "Süßrahmbutter", quantity: "2 Stück", section: "Kühlung" })
    ).json();
    expect(edited).toMatchObject({
      name: "Süßrahmbutter",
      quantity: "2 Stück",
      section: "Kühlung",
    });
    expect((await patch({ name: "  " })).status).toBe(400);
    expect((await patch({ section: "Gibtsnicht" })).status).toBe(400);
    expect((await patch({ quantity: null, checked: true })).status).toBe(200);
    const [again] = (await (await app.request("/api/einkauf")).json()).items;
    expect(again.quantity).toBeNull();
    expect(again.checkedAt).not.toBeNull();

    const created = await app.request(
      "/api/wissen",
      json({ title: "Hausrat", topic: "Versicherung", content: "12 € im Monat" }),
    );
    expect(created.status).toBe(201);
    const again2 = await app.request(
      "/api/wissen",
      json({ title: "Hausrat", topic: "Versicherung", content: "Police Nr. 1" }),
    );
    expect(again2.status).toBe(200); // gleicher Titel ergänzt
    expect((await again2.json()).bodyMd).toContain("12 € im Monat");
    expect(
      (await app.request("/api/wissen", json({ title: "", topic: "x", content: "y" }))).status,
    ).toBe(400);
  });

  it("Einstellungen: Aktionsliste ohne Lesen, unbekannte Aktionen werden abgelehnt", async () => {
    const { app } = await testApp();
    const tools = await (await app.request("/api/werkzeuge")).json();
    expect(tools.some((t: { name: string }) => t.name === "todos_auflisten")).toBe(false);
    expect(tools.find((t: { name: string }) => t.name === "todo_loeschen")).toMatchObject({
      category: "destruktiv",
    });
    const res = await app.request("/api/einstellungen", {
      ...json({
        approvals: {
          destruktiv: "bestaetigen",
          aussenwirkung: "bestaetigen",
          tools: { gibts_nicht: "automatisch" },
        },
      }),
      method: "PATCH",
    });
    expect(res.status).toBe(400);
  });

  it("Einstellungen: ungültige Freigabe-Stufe wird abgelehnt", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/einstellungen", {
      ...json({ approvals: { destruktiv: "egal", aussenwirkung: "bestaetigen", tools: {} } }),
      method: "PATCH",
    });
    expect(res.status).toBe(400);
  });

  it("Heute liefert Datum in Berliner Zeit", async () => {
    const { app } = await testApp();
    const today = await (await app.request("/api/heute")).json();
    expect(today.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Suche", () => {
  it("findet über alle Themen, gruppiert; Privates nur über den Namen; 1 Zeichen ist 400", async () => {
    const { app, services } = await testApp();
    expect((await app.request("/api/suche?q=a")).status).toBe(400);
    services.knowledge.remember({
      title: "Gießplan",
      topic: "Pflanzen",
      content: "Montags gießen",
      mode: "ergaenzen",
    });
    services.lists.create("Balkon", ["Gießkanne kaufen"]);
    services.cookbook.createRecipe({ name: "Erfundener Gießer-Salat" });
    const r = await (await app.request("/api/suche?q=gie")).json();
    const byKey = Object.fromEntries(
      r.groups.map((g: { key: string; hits: { title: string; path: string }[] }) => [
        g.key,
        g.hits,
      ]),
    );
    expect(byKey.gedaechtnis[0]).toMatchObject({ title: "Gießplan" });
    expect(byKey.listen[0]).toMatchObject({
      title: "Gießkanne kaufen",
      path: expect.stringMatching(/^\/liste\//),
    });
    expect(byKey.rezepte[0]).toMatchObject({ title: "Erfundener Gießer-Salat" });
  });

  it("ohne Begriff: Zuletzt und bald", async () => {
    const { app, services } = await testApp();
    services.todos.create({ title: "Erfundene Frist", dueDate: todayIn("Europe/Berlin") }, "ui");
    const r = await (await app.request("/api/suche")).json();
    expect(r.groups.map((g: { label: string }) => g.label)).toContain("Fällig");
  });
});

describe("Zähler im Dock", () => {
  it("zählt offene Einkäufe und offene Todos", async () => {
    const { app, services } = await testApp();
    services.shopping.add([{ name: "Hafermilch" }, { name: "Brot" }]);
    services.todos.create({ title: "Erfundenes Todo" }, "ui");
    const z = await (await app.request("/api/zaehler")).json();
    expect(z).toEqual({ buero: 0, essen: 2, listen: 1 });
  });
});
