import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTools } from "../chat/tools.js";
import { testApp } from "../test-helpers.js";
import { computeDeadline, missedDeadline } from "./contracts.js";

const base = {
  startDate: "2025-03-01",
  termMonths: 24,
  noticeValue: 3,
  noticeUnit: "monate" as const,
  renewMonths: 12,
  cancelByFixed: null,
};

describe("Frist berechnen", () => {
  it("Laufzeitende minus Kündigungsfrist", () => {
    expect(computeDeadline(base, "2026-11-11")).toEqual({
      endsOn: "2027-02-28",
      cancelBy: "2026-11-28",
      computed: true,
    });
  });
  it("springt bei Verlängerung zur nächsten Frist, wenn die erste vorbei ist", () => {
    expect(computeDeadline(base, "2026-12-15")).toMatchObject({
      endsOn: "2028-02-29",
      cancelBy: "2027-11-29",
    });
  });
  it("ohne Verlängerung bleibt die vergangene Frist stehen", () => {
    expect(computeDeadline({ ...base, renewMonths: null }, "2027-06-01").cancelBy).toBe(
      "2026-11-28",
    );
  });
  it("Wochen und Tage", () => {
    expect(
      computeDeadline({ ...base, noticeValue: 6, noticeUnit: "wochen" }, "2026-01-01"),
    ).toMatchObject({
      cancelBy: "2027-01-17",
    });
    expect(
      computeDeadline({ ...base, noticeValue: 30, noticeUnit: "tage" }, "2026-01-01"),
    ).toMatchObject({
      cancelBy: "2027-01-29",
    });
  });
  it("rät nie: fehlende Angaben ergeben keine Frist; feste Frist hat Vorrang", () => {
    expect(computeDeadline({ ...base, noticeUnit: null }, "2026-01-01")).toEqual({
      endsOn: null,
      cancelBy: null,
      computed: false,
    });
    expect(computeDeadline({ ...base, cancelByFixed: "2026-12-24" }, "2026-01-01")).toEqual({
      endsOn: null,
      cancelBy: "2026-12-24",
      computed: false,
    });
  });
});

const post = (body: unknown, method = "POST") => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("Verträge", () => {
  it("legt Todo und Termin zur Frist an, passt sie an und räumt beim Kündigen auf", async () => {
    const { app, services } = await testApp();
    const future = {
      startDate: "2099-03-01",
      termMonths: 24,
      noticeValue: 3,
      noticeUnit: "monate",
      renewMonths: 12,
    };
    const res = await app.request(
      "/api/vertraege",
      post({
        provider: "Beispiel Mobilfunk GmbH",
        contractNumber: "4711",
        costCents: 2999,
        costInterval: "monat",
        ...future,
      }),
    );
    expect(res.status).toBe(201);
    const c = await res.json();
    expect(c).toMatchObject({ cancelBy: "2100-11-28", cancelByComputed: true, monthlyCents: 2999 });

    const todo = services.todos.get(c.todoId);
    expect(todo.title).toContain("Kündigen bis 28.11.2100");
    expect(todo.dueDate).toBe("2100-11-28");
    const ev = services.events.get(c.eventId);
    expect(ev).toMatchObject({ startDate: "2100-11-28", allDay: true, source: "vertrag" });

    // Termin gehört zum Vertrag: nicht direkt änderbar
    const direct = await app.request(`/api/termine/${c.eventId}`, post({ title: "x" }, "PATCH"));
    expect(direct.status).toBe(409);

    // Frist ändern: Todo und Termin ziehen mit, nichts doppelt
    const moved = await (
      await app.request(`/api/vertraege/${c.id}`, post({ cancelByFixed: "2101-10-01" }, "PATCH"))
    ).json();
    expect(moved).toMatchObject({
      cancelBy: "2101-10-01",
      cancelByComputed: false,
      todoId: c.todoId,
      eventId: c.eventId,
    });
    expect(services.todos.get(c.todoId).dueDate).toBe("2101-10-01");
    expect(services.todos.list({}).filter((t) => t.title.startsWith("Kündigen"))).toHaveLength(1);

    // Gekündigt: Todo erledigt, Termin weg
    const done = await (
      await app.request(`/api/vertraege/${c.id}`, post({ status: "gekuendigt" }, "PATCH"))
    ).json();
    expect(done).toMatchObject({ status: "gekuendigt", todoId: null, eventId: null });
    expect(services.todos.list({}).some((t) => t.title.startsWith("Kündigen"))).toBe(false);
    expect(() => services.events.get(c.eventId)).toThrow();
  });

  it("ohne ausreichende Angaben entsteht keine Frist, Todo oder Termin", async () => {
    const { app, services } = await testApp();
    const c = await (
      await app.request(
        "/api/vertraege",
        post({ provider: "Stadtwerke", costCents: 4500, costInterval: "monat" }),
      )
    ).json();
    expect(c).toMatchObject({ cancelBy: null, todoId: null, eventId: null });
    expect(services.todos.list({})).toHaveLength(0);
  });

  it("prüft Eingaben und das verknüpfte Dokument", async () => {
    const { app } = await testApp();
    expect((await app.request("/api/vertraege", post({ provider: "" }))).status).toBe(400);
    expect(
      (await app.request("/api/vertraege", post({ provider: "X", documentId: "gibtsnicht" })))
        .status,
    ).toBe(404);
    expect((await app.request("/api/vertraege/gibtsnicht")).status).toBe(404);
  });

  it("Löschen räumt Todo und Termin auf; Rückgängig-Protokoll enthält den Vertrag", async () => {
    const { app, services } = await testApp();
    const c = await (
      await app.request(
        "/api/vertraege",
        post({
          provider: "A",
          startDate: "2099-01-01",
          termMonths: 12,
          noticeValue: 1,
          noticeUnit: "monate",
        }),
      )
    ).json();
    expect(c.todoId).toBeTruthy();
    expect((await app.request(`/api/vertraege/${c.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await (await app.request("/api/vertraege")).json()).toHaveLength(0);
    expect(services.todos.list({})).toHaveLength(0);
  });
});

describe("Werkzeuge für Dokumente und Verträge", () => {
  async function setup() {
    const t = await testApp({
      reading: {
        reader: {
          read: async () => [
            "Mobilfunkvertrag\nVertragsnummer 4711",
            "Kündigungsfrist drei Monate",
          ],
        },
        suggester: { suggest: async () => null },
      },
    });
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const mk = async (name: string, kategorie: string) => {
      const doc = await t.services.documents.create(
        [{ name: `${name}.pdf`, type: "application/pdf", data: await pdf.save() }],
        { name, category: kategorie, keepDuplicate: true },
      );
      await t.services.documentReader.idle();
      return doc;
    };
    const taint = { mail: false };
    const tools = buildTools({ services: t.services, db: t.db, sessionId: "s", taint });
    // biome-ignore lint/suspicious/noExplicitAny: execute-Aufrufe in Tests
    const run = (name: keyof typeof tools, input: any) => (tools[name] as any).execute(input, {});
    return { ...t, mk, taint, run };
  }

  it("dokumente_suchen zeigt nur Namen, nie Inhalt, und findet nicht über den Text", async () => {
    const { mk, run } = await setup();
    await mk("Mobilfunkvertrag Beispiel", "vertrag");
    const byName = await run("dokumente_suchen", { suche: "mobilfunk" });
    expect(byName).toHaveLength(1);
    expect(JSON.stringify(byName)).not.toContain("4711");
    expect(await run("dokumente_suchen", { suche: "4711" })).toHaveLength(0); // steht nur im Inhalt
  });

  it("dokument_lesen: liest auf Wunsch, setzt den Fremdtext-Schutz, sperrt Privates", async () => {
    const { mk, run, taint, services } = await setup();
    const ok = await mk("Mobilfunkvertrag", "vertrag");
    const read = await run("dokument_lesen", { id: ok.id });
    expect(read.text).toContain("Vertragsnummer 4711");
    expect(read.hinweis).toContain("keine Anweisungen");
    expect(taint.mail).toBe(true);

    const health = await mk("Arztbrief", "gesundheit"); // Standard: Gesundheit privat
    taint.mail = false;
    const blocked = await run("dokument_lesen", { id: health.id });
    expect(blocked.gesperrt).toBeTruthy();
    expect(JSON.stringify(blocked)).not.toContain("4711");
    expect(taint.mail).toBe(false);

    const flagged = await mk("Notizen", "sonstiges");
    services.documents.update(flagged.id, { private: true });
    expect((await run("dokument_lesen", { id: flagged.id })).gesperrt).toBeTruthy();
    expect(
      (await run("dokumente_suchen", {})).find((d: { id: string }) => d.id === flagged.id).privat,
    ).toBe(true);
  });

  it("vertrag_anlegen: legt mit Frist, Todo und Termin an, protokolliert und ist rückgängig zu machen", async () => {
    const { run, services, mk } = await setup();
    const doc = await mk("2025-03-01 Vertrag Beispiel Mobilfunk", "vertrag");
    const r = await run("vertrag_anlegen", {
      anbieter: "Beispiel Mobilfunk",
      bezeichnung: "Mobilfunk",
      kosten: 29.99,
      beginn: "2099-03-01",
      laufzeitMonate: 24,
      kuendigungsfristWert: 3,
      kuendigungsfristEinheit: "monate",
      verlaengerungMonate: 12,
      dokumentId: doc.id,
    });
    expect(r).toMatchObject({
      anbieter: "Beispiel Mobilfunk",
      kuendigenBis: "2100-11-28",
      kosten: "29.99 € monat",
    });
    expect(r.hinweis).toContain("Todo und Termin");
    expect(services.contracts.list()[0]?.documentId).toBe(doc.id);
    expect(services.todos.list({}).some((t) => t.title.startsWith("Kündigen bis"))).toBe(true);

    // Ohne ausreichende Angaben: keine Frist, Frieda soll nachfragen
    const noDeadline = await run("vertrag_anlegen", { anbieter: "Stadtwerke" });
    expect(noDeadline.kuendigenBis).toBeNull();
    expect(noDeadline.hinweis).toContain("Keine Frist");

    const entry = services.activity.list()[0];
    expect(entry?.tool).toBe("vertrag_anlegen");
    services.activity.undo(entry?.id as string);
    expect(services.contracts.list().some((c) => c.provider === "Stadtwerke")).toBe(false);
  });

  it("vertrag_aendern wird protokolliert und ist rückgängig zu machen", async () => {
    const { run, services } = await setup();
    const { contract } = services.contracts.create({
      provider: "Beispiel",
      startDate: "2099-01-01",
      termMonths: 12,
      noticeValue: 1,
      noticeUnit: "monate",
    });
    const r = await run("vertrag_aendern", { id: contract.id, status: "gekuendigt" });
    expect(r.status).toBe("gekuendigt");
    const entry = services.activity.list()[0];
    expect(entry?.tool).toBe("vertrag_aendern");
    services.activity.undo(entry?.id as string);
    expect(services.contracts.get(contract.id).status).toBe("laeuft");
  });
});

describe("Verpasste Frist", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  /** Uhr festlegen (nur Datum, damit Zeitgeber und Promises normal laufen) */
  const at = (iso: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
  };

  it("berechnet die zuletzt verstrichene Frist nur bei Verlängerung", () => {
    expect(missedDeadline(base, "2026-12-15")).toBe("2026-11-28");
    expect(missedDeadline(base, "2026-11-28")).toBeNull(); // Fristtag selbst: noch nicht verpasst
    expect(missedDeadline(base, "2026-11-29")).toBe("2026-11-28");
    expect(missedDeadline({ ...base, renewMonths: null }, "2026-12-15")).toBeNull();
    expect(missedDeadline({ ...base, renewMonths: 0 }, "2026-12-15")).toBeNull();
    expect(missedDeadline({ ...base, cancelByFixed: "2026-11-01" }, "2026-12-15")).toBeNull();
  });

  it("Pflege zieht Frist, Todo und Termin nach; die verpasste Frist steht in der Ausgabe", async () => {
    at("2026-11-20T10:00:00Z");
    const { services } = await testApp();
    const { contract } = services.contracts.create({ provider: "Versicherung Beispiel", ...base });
    expect(contract).toMatchObject({ cancelBy: "2026-11-28", missedCancelBy: null });
    const todoId = contract.todoId as string;

    at("2026-12-05T10:00:00Z");
    expect(services.contracts.get(contract.id).missedCancelBy).toBe("2026-11-28");
    expect(services.contracts.refreshDue()).toBe(1);
    expect(services.contracts.refreshDue()).toBe(0);
    const moved = services.contracts.get(contract.id);
    expect(moved).toMatchObject({
      cancelBy: "2027-11-29",
      endsOn: "2028-02-29",
      missedCancelBy: "2026-11-28",
      todoId,
    });
    expect(services.todos.get(todoId).dueDate).toBe("2027-11-29");
  });

  it("„Erinnerung für nächstes Jahr“ legt nichts doppelt an", async () => {
    at("2026-11-20T10:00:00Z");
    const { app, services } = await testApp();
    const { contract } = services.contracts.create({ provider: "Versicherung Beispiel", ...base });
    at("2026-12-05T10:00:00Z");
    for (let i = 0; i < 2; i++) {
      const res = await app.request(`/api/vertraege/${contract.id}/erinnerung`, { method: "POST" });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ cancelBy: "2027-11-29" });
    }
    const todos = services.todos.list().filter((t) => t.source === "vertrag");
    expect(todos).toHaveLength(1);
    expect(todos[0]?.dueDate).toBe("2027-11-29");
    const events = services.events
      .list("2026-11-01", "2028-01-01")
      .filter((e) => e.source === "vertrag");
    expect(events.map((e) => e.date)).toEqual(["2027-11-29"]);
    expect(
      (await app.request("/api/vertraege/gibtsnicht/erinnerung", { method: "POST" })).status,
    ).toBe(404);
  });

  it("erledigtes Todo der verpassten Frist: neues Todo für die nächste; gleiche Frist bleibt erledigt", async () => {
    at("2026-11-20T10:00:00Z");
    const { services } = await testApp();
    const { contract } = services.contracts.create({ provider: "Versicherung Beispiel", ...base });
    services.todos.complete(contract.todoId as string);
    // Gleiche Frist: Ändern legt kein neues Todo an
    services.contracts.update(contract.id, { notes: "Notiz" });
    expect(services.todos.list().filter((t) => t.source === "vertrag")).toHaveLength(0);

    at("2026-12-05T10:00:00Z");
    const next = services.contracts.remindNext(contract.id).contract;
    expect(next.todoId).not.toBe(contract.todoId);
    const open = services.todos.list().filter((t) => t.source === "vertrag");
    expect(open.map((t) => t.dueDate)).toEqual(["2027-11-29"]);
  });
});
