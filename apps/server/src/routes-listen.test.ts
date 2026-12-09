import { describe, expect, it } from "vitest";
import { testApp } from "./test-helpers.js";

// Nur erfundene Listen, Einträge und Notizen
const json = (method: string, body?: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("Listen", () => {
  it("anlegen, Einträge abhaken, Erledigte entfernen, umbenennen, löschen", async () => {
    const { app } = await testApp();
    const list = await (
      await app.request("/api/listen", json("POST", { name: "Packliste" }))
    ).json();
    const a = await (
      await app.request(`/api/listen/${list.id}/eintraege`, json("POST", { text: "Ladekabel" }))
    ).json();
    await app.request(`/api/listen/${list.id}/eintraege`, json("POST", { text: "Zahnbürste" }));
    await app.request(`/api/listeneintraege/${a.id}`, json("PATCH", { erledigt: true }));

    const overview = await (await app.request("/api/listen")).json();
    expect(overview[0]).toMatchObject({ name: "Packliste", open: 1, done: 1 });

    const detail = await (await app.request(`/api/listen/${list.id}`)).json();
    expect(detail.items.map((i: { text: string }) => i.text)).toEqual(["Zahnbürste", "Ladekabel"]);

    const cleared = await (
      await app.request(`/api/listen/${list.id}/erledigte-entfernen`, json("POST"))
    ).json();
    expect(cleared.removed).toBe(1);

    await app.request(`/api/listen/${list.id}`, json("PATCH", { name: "Packliste Sommer" }));
    expect((await (await app.request("/api/listen")).json())[0].name).toBe("Packliste Sommer");
    expect((await app.request(`/api/listen/${list.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/listen/${list.id}`)).status).toBe(404);
  });
});

describe("Notizen", () => {
  it("anlegen, ändern, löschen", async () => {
    const { app } = await testApp();
    const n = await (
      await app.request("/api/notizen", json("POST", { title: "Ideen", body: "erste Zeile" }))
    ).json();
    const changed = await (
      await app.request(`/api/notizen/${n.id}`, json("PATCH", { body: "neue Zeile" }))
    ).json();
    expect(changed).toMatchObject({ title: "Ideen", body: "neue Zeile" });
    expect((await (await app.request("/api/notizen")).json()).length).toBe(1);
    expect((await app.request(`/api/notizen/${n.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/notizen/${n.id}`)).status).toBe(404);
  });
});

describe("Todos: versehentlich abgehakt", () => {
  it("wieder öffnen entfernt die unberührte Folgeaufgabe einer Wiederholung", async () => {
    const { app, services } = await testApp();
    const t = services.todos.create({
      title: "Erfundene Pflanzen gießen",
      dueDate: "2026-11-18",
      recurrence: { freq: "daily", interval: 3 },
    }).todo;
    const done = await (await app.request(`/api/todos/${t.id}/erledigen`, json("POST"))).json();
    expect(done.next.dueDate).toBe("2026-11-21");
    await app.request(`/api/todos/${t.id}/wieder-oeffnen`, json("POST"));
    const open = services.todos.list();
    expect(open.map((x) => x.id)).toEqual([t.id]);
  });
});
