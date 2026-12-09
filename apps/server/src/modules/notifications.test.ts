import { describe, expect, it } from "vitest";
import { DEFAULTS, getSetting, type NotificationSettings, setSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";
import { NotificationScheduler } from "./notifications.js";
import type { PushSender } from "./push.js";

const IPHONE = "https://web.push.apple.com/iphone";
const KEYS = { p256dh: "BPublicKeyAAAA", auth: "authAAAA" };

interface Sent {
  endpoint: string;
  payload: { title: string; body: string; url: string; tag?: string };
}

/** Push-Versand im Test: merkt sich alles; Adressen mit „tot“ antworten 410, mit „kaputt“ 500. */
function fakeSender() {
  const sent: Sent[] = [];
  const sender: PushSender = {
    async send(target, payload) {
      sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
      if (target.endpoint.includes("tot")) return { status: 410 };
      if (target.endpoint.includes("kaputt")) return { status: 500 };
      return { status: 201 };
    },
  };
  return { sender, sent };
}

type Patch = { [K in keyof NotificationSettings]?: Partial<NotificationSettings[K]> } & {
  hideContent?: boolean;
};

async function setup(opts: { devices?: string[]; settings?: Patch } = {}) {
  const fake = fakeSender();
  const t = await testApp({ pushSender: fake.sender });
  for (const endpoint of opts.devices ?? [IPHONE]) {
    t.services.push.subscribe({ endpoint, keys: KEYS }, "Gerät");
  }
  const configure = (patch: Patch) => {
    const cur = getSetting(t.db, "notifications");
    setSetting(t.db, "notifications", {
      overview: { ...cur.overview, ...patch.overview },
      events: { ...cur.events, ...patch.events },
      deadlines: { ...cur.deadlines, ...patch.deadlines },
      featsDue: cur.featsDue,
      mails: cur.mails,
      reminders: cur.reminders,
      mealAsk: cur.mealAsk,
      quiet: { ...cur.quiet, ...patch.quiet },
      hideContent: patch.hideContent ?? cur.hideContent,
    });
  };
  // Die Tests rechnen mit den früheren Stufen; neu ist 14 und 2 Tage
  configure({ deadlines: { daysBefore: [30, 7, 1] } });
  if (opts.settings) configure(opts.settings);
  const scheduler = () =>
    new NotificationScheduler({
      db: t.db,
      push: t.services.push,
      todos: t.services.todos,
      events: t.services.events,
      contracts: t.services.contracts,
      timeZone: "Europe/Berlin",
      onError: (e) => {
        throw e;
      },
    });
  const s = scheduler();
  const log = () =>
    t.db.$client.prepare("select kind, ref_key, devices from notification_log").all() as {
      kind: string;
      ref_key: string;
      devices: number;
    }[];
  return { ...t, ...fake, scheduler, s, configure, log };
}

/** Berliner Ortszeit im Winter (UTC+1) */
const winter = (local: string) => new Date(`${local}:00+01:00`);

const onlyOverview: Patch = { events: { on: false }, deadlines: { on: false } };
const onlyEvents: Patch = { overview: { on: false }, deadlines: { on: false } };
const onlyDeadlines: Patch = { overview: { on: false }, events: { on: false } };

describe("Benachrichtigungen: Tagesüberblick", () => {
  it("kommt einmal am Tag ab der Uhrzeit, nicht davor und nicht nach der Kulanz", async () => {
    const t = await setup({ settings: onlyOverview });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:29"));
    expect(t.sent).toHaveLength(0);
    await t.s.tick(winter("2027-01-15T07:30"));
    await t.s.tick(winter("2027-01-15T07:31"));
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.payload).toEqual({
      title: "Frieda",
      body: "Heute: 1 Todo.",
      url: "/",
      tag: "overview-2027-01-15",
    });
    // Am nächsten Tag (Todo ist überfällig): nur bis 3 Stunden nach der Uhrzeit
    await t.s.tick(winter("2027-01-16T10:31"));
    expect(t.sent).toHaveLength(1);
    await t.s.tick(winter("2027-01-16T10:30"));
    expect(t.sent).toHaveLength(2);
    expect(t.log().map((l) => l.ref_key)).toEqual(["2027-01-15", "2027-01-16"]);
  });

  it("zählt Termine, Todos und Fristen; Fristen-Todos und -Termine nicht doppelt", async () => {
    const t = await setup({ settings: onlyOverview });
    const day = "2027-01-15";
    t.services.events.create({ title: "Zahnarzt", startDate: day, startTime: "14:00" });
    t.services.events.create({ title: "Messe", startDate: day, allDay: true });
    t.services.todos.create({ title: "Steuer", dueDate: day });
    // Frist heute: erzeugt ein Todo und einen Termin (Quelle „vertrag“), zählt aber nur als Frist
    t.services.contracts.create({ provider: "Stromanbieter Beispiel", cancelByFixed: day });
    t.services.contracts.create({ provider: "Fitness Beispiel", cancelByFixed: "2027-02-10" });
    t.services.contracts.create({ provider: "Weit weg", cancelByFixed: "2027-06-01" });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.sent[0]?.payload.body).toBe("Heute: 2 Termine, 1 Todo, 2 Fristen.");
  });

  it("ist alles 0, kommt kein Überblick (und nichts wird protokolliert)", async () => {
    const t = await setup({ settings: onlyOverview });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.sent).toHaveLength(0);
    expect(t.log()).toEqual([]);
  });

  it("nach einem Neustart (neuer Planer, gleiche Datenbank) kommt nichts doppelt", async () => {
    const t = await setup({ settings: onlyOverview });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:30"));
    await t.scheduler().tick(winter("2027-01-15T07:35"));
    expect(t.sent).toHaveLength(1);
  });

  it("Titel ist der Name der Assistentin aus der Einstellung", async () => {
    const t = await setup({ settings: onlyOverview });
    setSetting(t.db, "assistant", { ...getSetting(t.db, "assistant"), name: "Hilde" });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.sent[0]?.payload.title).toBe("Hilde");
  });
});

describe("Benachrichtigungen: Termin-Erinnerung", () => {
  it("kommt zur richtigen Minute mit Uhrzeit und Ort, nur einmal", async () => {
    const t = await setup({ settings: onlyEvents });
    const { event } = t.services.events.create({
      title: "Zahnarzt",
      startDate: "2027-01-15",
      startTime: "14:00",
      location: "Praxis",
    });
    await t.s.tick(winter("2027-01-15T13:29"));
    expect(t.sent).toHaveLength(0);
    await t.s.tick(winter("2027-01-15T13:30"));
    await t.s.tick(winter("2027-01-15T13:31"));
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.payload).toEqual({
      title: "Frieda",
      body: "In 30 Min: Zahnarzt (14:00, Praxis)",
      url: "/kalender",
      tag: `event-${event.id}-2027-01-15`,
    });
    expect(t.log()[0]?.ref_key).toBe(`${event.id}:2027-01-15:14:00`);
  });

  it("ganztägige, Fristen-Termine und gelöschte Termine werden nicht erinnert", async () => {
    const t = await setup({ settings: onlyEvents });
    t.services.events.create({ title: "Messe", startDate: "2027-01-15", allDay: true });
    t.services.events.create(
      { title: "Frist", startDate: "2027-01-15", startTime: "12:00" },
      "vertrag",
    );
    const { event } = t.services.events.create({
      title: "Abgesagt",
      startDate: "2027-01-15",
      startTime: "15:00",
    });
    t.services.events.remove(event.id);
    for (const time of ["00:00", "07:00", "11:30", "14:30"]) {
      await t.s.tick(winter(`2027-01-15T${time}`));
    }
    expect(t.sent).toHaveLength(0);
  });

  it("ein verschobener Termin wird neu erinnert", async () => {
    const t = await setup({ settings: onlyEvents });
    const { event } = t.services.events.create({
      title: "Friseur",
      startDate: "2027-01-15",
      startTime: "16:00",
    });
    await t.s.tick(winter("2027-01-15T15:30"));
    t.services.events.update(event.id, { startTime: "17:00" });
    await t.s.tick(winter("2027-01-15T16:30"));
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "In 30 Min: Friseur (16:00)",
      "In 30 Min: Friseur (17:00)",
    ]);
  });

  it("kommt höchstens 10 Minuten zu spät und nie nach Beginn", async () => {
    const t = await setup({ settings: onlyEvents });
    t.services.events.create({ title: "Spät", startDate: "2027-01-15", startTime: "18:00" });
    t.services.events.create({ title: "Knapp", startDate: "2027-01-15", startTime: "19:00" });
    await t.s.tick(winter("2027-01-15T17:41")); // 11 Minuten nach der Erinnerungszeit
    await t.s.tick(winter("2027-01-15T18:00")); // Beginn
    expect(t.sent).toHaveLength(0);
    await t.s.tick(new Date("2027-01-15T18:39:20+01:00"));
    expect(t.sent.map((s) => s.payload.body)).toEqual(["In 21 Min: Knapp (19:00)"]);
  });

  it("ein Termin kurz nach Mitternacht wird am Vorabend erinnert", async () => {
    const t = await setup({ settings: { ...onlyEvents, quiet: { on: false } } });
    t.services.events.create({ title: "Nachtzug", startDate: "2027-01-16", startTime: "00:10" });
    await t.s.tick(winter("2027-01-15T23:40"));
    expect(t.sent.map((s) => s.payload.body)).toEqual(["In 30 Min: Nachtzug (00:10)"]);
  });
});

describe("Benachrichtigungen: Vertragsfristen", () => {
  it("Stufen 30, 7 und 1 Tag je einmal zur eingestellten Uhrzeit", async () => {
    const t = await setup({ settings: onlyDeadlines });
    const { contract } = t.services.contracts.create({
      provider: "Mobilfunk Beispiel",
      cancelByFixed: "2027-02-14",
    });
    await t.s.tick(winter("2027-01-15T08:59"));
    expect(t.sent).toHaveLength(0);
    for (const day of ["2027-01-15", "2027-02-07", "2027-02-08", "2027-02-13"]) {
      await t.s.tick(winter(`${day}T09:00`));
      await t.s.tick(winter(`${day}T23:59`));
    }
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Frist in 30 Tagen: Kündigung Mobilfunk Beispiel bis 14.02.",
      "Frist in 7 Tagen: Kündigung Mobilfunk Beispiel bis 14.02.",
      "Morgen läuft die Frist ab: Kündigung Mobilfunk Beispiel bis 14.02.",
    ]);
    expect(t.sent[0]?.payload).toMatchObject({
      url: "/vertraege",
      tag: `deadline-${contract.id}`,
    });
    expect(t.log().map((l) => l.ref_key)).toEqual([
      `${contract.id}:2027-02-14:30`,
      `${contract.id}:2027-02-14:7`,
      `${contract.id}:2027-02-14:1`,
    ]);
  });

  it("geänderte Frist erzeugt neue Stufen; beendete Verträge melden sich nicht", async () => {
    const t = await setup({ settings: onlyDeadlines });
    const { contract } = t.services.contracts.create({
      provider: "Mobilfunk Beispiel",
      title: "Tarif S",
      cancelByFixed: "2027-02-14",
    });
    await t.s.tick(winter("2027-02-07T09:00"));
    t.services.contracts.update(contract.id, { cancelByFixed: "2027-02-21" });
    await t.s.tick(winter("2027-02-14T09:00"));
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Frist in 7 Tagen: Kündigung Mobilfunk Beispiel Tarif S bis 14.02.",
      "Frist in 7 Tagen: Kündigung Mobilfunk Beispiel Tarif S bis 21.02.",
    ]);
    t.services.contracts.update(contract.id, { status: "beendet" });
    await t.s.tick(winter("2027-02-20T09:00"));
    expect(t.sent).toHaveLength(2);
  });
});

describe("Benachrichtigungen: Ruhezeit", () => {
  it("verschiebt eine Erinnerung auf das Ende der Ruhezeit, wenn sie dann noch zutrifft", async () => {
    const t = await setup({ settings: onlyEvents }); // Ruhezeit 22:00 bis 07:00
    t.services.events.create({ title: "Bäcker", startDate: "2027-01-15", startTime: "07:20" });
    t.services.events.create({ title: "Früh", startDate: "2027-01-15", startTime: "06:45" });
    await t.s.tick(winter("2027-01-15T06:15"));
    await t.s.tick(winter("2027-01-15T06:50"));
    expect(t.sent).toHaveLength(0);
    await t.s.tick(winter("2027-01-15T07:00"));
    expect(t.sent.map((s) => s.payload.body)).toEqual(["In 20 Min: Bäcker (07:20)"]);
  });

  it("über Mitternacht: abends verschoben auf den Morgen, entfällt wenn vorbei", async () => {
    const t = await setup({
      settings: { ...onlyEvents, quiet: { on: true, from: "23:00", to: "06:30" } },
    });
    t.services.events.create({ title: "Nachtzug", startDate: "2027-01-16", startTime: "00:20" });
    t.services.events.create({ title: "Bus", startDate: "2027-01-16", startTime: "06:50" });
    for (const time of ["2027-01-15T23:50", "2027-01-16T00:00", "2027-01-16T06:20"]) {
      await t.s.tick(winter(time));
    }
    expect(t.sent).toHaveLength(0);
    await t.s.tick(winter("2027-01-16T06:30"));
    expect(t.sent.map((s) => s.payload.body)).toEqual(["In 20 Min: Bus (06:50)"]);
  });

  it("Überblick und Fristen in der Ruhezeit warten bis zum Ende; auf den nächsten Tag verschoben entfallen sie", async () => {
    const t = await setup({
      settings: {
        events: { on: false },
        overview: { time: "23:30" },
        deadlines: { time: "06:00" },
      },
    });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    t.services.contracts.create({ provider: "Beispiel", cancelByFixed: "2027-01-22" });
    await t.s.tick(winter("2027-01-15T06:00"));
    expect(t.sent).toHaveLength(0);
    await t.s.tick(winter("2027-01-15T07:00"));
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Frist in 7 Tagen: Kündigung Beispiel bis 22.01.",
    ]);
    // Überblick um 23:30 liegt in der Ruhezeit, deren Ende ist morgen: entfällt
    await t.s.tick(winter("2027-01-15T23:30"));
    await t.s.tick(winter("2027-01-16T07:00"));
    expect(t.sent).toHaveLength(1);
  });

  it("verspätet (z. B. nach einem Neustart) wird in der Ruhezeit nichts nachgeholt", async () => {
    const t = await setup({ settings: { ...onlyOverview, overview: { time: "21:00" } } });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T22:30"));
    expect(t.sent).toHaveLength(0);
  });
});

describe("Benachrichtigungen: Inhalt verbergen", () => {
  it("neutrale Texte ohne Namen, Zahlen und Orte", async () => {
    const t = await setup({ settings: { hideContent: true } });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    t.services.events.create({
      title: "Zahnarzt",
      startDate: "2027-01-15",
      startTime: "08:00",
      location: "Praxis",
    });
    t.services.contracts.create({ provider: "Mobilfunk Beispiel", cancelByFixed: "2027-01-16" });
    await t.s.tick(winter("2027-01-15T07:30"));
    await t.s.tick(winter("2027-01-15T09:00"));
    const bodies = t.sent.map((s) => s.payload.body);
    expect(bodies).toEqual([
      "Dein Tagesüberblick liegt bereit.",
      "Du hast einen Termin.",
      "Eine Frist rückt näher.",
    ]);
    for (const b of bodies) {
      expect(b).not.toMatch(/\d|Zahnarzt|Praxis|Mobilfunk|Steuer/);
    }
  });
});

describe("Benachrichtigungen: Geräte und Protokoll", () => {
  it("zwei Geräte: beide erhalten; ein Gerät mit 410 wird entfernt, das Protokoll trotzdem geschrieben", async () => {
    const t = await setup({
      devices: [IPHONE, "https://web.push.apple.com/tot"],
      settings: onlyOverview,
    });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.sent.map((s) => s.endpoint).sort()).toEqual([
      IPHONE,
      "https://web.push.apple.com/tot",
    ]);
    expect(t.services.push.list()).toHaveLength(1);
    expect(t.log()).toEqual([{ kind: "overview", ref_key: "2027-01-15", devices: 1 }]);
  });

  it("kein Gerät: nichts gesendet, nichts protokolliert", async () => {
    const t = await setup({ devices: [], settings: onlyOverview });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.sent).toHaveLength(0);
    expect(t.log()).toEqual([]);
  });

  it("kein Gerät erreicht (Fehler 500): nicht protokolliert, der nächste Durchlauf versucht es erneut", async () => {
    const t = await setup({
      devices: ["https://web.push.apple.com/kaputt"],
      settings: onlyOverview,
    });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await t.s.tick(winter("2027-01-15T07:30"));
    expect(t.log()).toEqual([]);
    t.services.push.subscribe({ endpoint: IPHONE, keys: KEYS }, "iPhone");
    await t.s.tick(winter("2027-01-15T07:31"));
    expect(t.log()).toHaveLength(1);
  });

  it("Fehler im Durchlauf werden geloggt statt geworfen", async () => {
    const t = await setup({ settings: onlyOverview });
    const errors: unknown[] = [];
    const s = new NotificationScheduler({
      db: t.db,
      push: t.services.push,
      todos: t.services.todos,
      events: {
        list() {
          throw new Error("kaputt");
        },
      } as unknown as typeof t.services.events,
      contracts: t.services.contracts,
      timeZone: "Europe/Berlin",
      onError: (e) => errors.push(e),
    });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-01-15" });
    await expect(s.tick(winter("2027-01-15T07:30"))).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
  });
});

describe("Benachrichtigungen: Sommerzeit", () => {
  it("Frühjahr (28.03.2027): Überblick und Erinnerung nach Sommerzeit", async () => {
    const t = await setup({ settings: { deadlines: { on: false } } });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-03-28" });
    t.services.events.create({ title: "Brunch", startDate: "2027-03-28", startTime: "09:00" });
    await t.s.tick(new Date("2027-03-28T05:29:00Z"));
    expect(t.sent).toHaveLength(0);
    await t.s.tick(new Date("2027-03-28T05:30:00Z")); // 07:30 Sommerzeit
    await t.s.tick(new Date("2027-03-28T06:30:00Z")); // 08:30 Sommerzeit
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Heute: 1 Termin, 1 Todo.",
      "In 30 Min: Brunch (09:00)",
    ]);
  });

  it("Herbst (31.10.2027): Überblick und Erinnerung nach Winterzeit", async () => {
    const t = await setup({ settings: { deadlines: { on: false } } });
    t.services.todos.create({ title: "Steuer", dueDate: "2027-10-31" });
    t.services.events.create({ title: "Lauf", startDate: "2027-10-31", startTime: "10:00" });
    await t.s.tick(new Date("2027-10-31T05:30:00Z")); // 06:30 Winterzeit
    expect(t.sent).toHaveLength(0);
    await t.s.tick(new Date("2027-10-31T06:30:00Z")); // 07:30 Winterzeit
    await t.s.tick(new Date("2027-10-31T08:30:00Z")); // 09:30 Winterzeit
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Heute: 1 Termin, 1 Todo.",
      "In 30 Min: Lauf (10:00)",
    ]);
  });
});

describe("Benachrichtigungen: Einstellungen", () => {
  const put = (body: unknown) => ({
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("liefert die Standardwerte und speichert vollständige Einstellungen", async () => {
    const { app } = await testApp();
    expect(await (await app.request("/api/push/einstellungen")).json()).toEqual(
      DEFAULTS.notifications,
    );
    const next = {
      ...DEFAULTS.notifications,
      overview: { on: false, time: "06:45" },
      deadlines: { on: true, daysBefore: [1, 30, 7, 7], time: "08:15" },
    };
    const res = await app.request("/api/push/einstellungen", put(next));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      overview: { on: false, time: "06:45" },
      deadlines: { on: true, daysBefore: [30, 7, 1], time: "08:15" },
    });
    expect((await (await app.request("/api/push/einstellungen")).json()).overview.time).toBe(
      "06:45",
    );
  });

  it("lehnt ungültige Werte ab", async () => {
    const { app } = await testApp();
    const d = DEFAULTS.notifications;
    for (const bad of [
      { ...d, overview: { on: true, time: "25:00" } },
      { ...d, overview: { on: true, time: "7:30" } },
      { ...d, events: { on: true, minutesBefore: 45 } },
      { ...d, deadlines: { ...d.deadlines, daysBefore: [] } },
      { ...d, deadlines: { ...d.deadlines, daysBefore: [5] } },
      { ...d, quiet: { on: true, from: "22:00" } },
    ]) {
      expect((await app.request("/api/push/einstellungen", put(bad))).status).toBe(400);
    }
  });
});
