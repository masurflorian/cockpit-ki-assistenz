import { describe, expect, it } from "vitest";
import { MAIL_SENSITIVE } from "../chat/approval.js";
import { checkMemory } from "../lib/memory-guard.js";
import { getSetting, setSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";
import type { PushSender } from "./push.js";

// Nur erfundene Daten

const winter = (local: string) => new Date(`${local}:00+01:00`);

async function setup() {
  const sent: { title: string; body: string }[] = [];
  const pushSender: PushSender = {
    async send(_t, payload) {
      sent.push(JSON.parse(payload));
      return { status: 201 };
    },
  };
  const t = await testApp({ pushSender });
  t.services.push.subscribe(
    {
      endpoint: "https://web.push.apple.com/x",
      keys: { p256dh: "BPublicKeyAAAA", auth: "authAAAA" },
    },
    "Gerät",
  );
  const cur = getSetting(t.db, "notifications");
  setSetting(t.db, "notifications", {
    ...cur,
    overview: { ...cur.overview, on: false },
    quiet: { ...cur.quiet, on: false },
  });
  const chatTexts = () => {
    const session = t.services.chatStore.activeSession();
    return t.services.chatStore
      .load(session.id)
      .flatMap((m) => m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])));
  };
  return { ...t, sent, chatTexts };
}

describe("Erinnerungen auf Zuruf", () => {
  it("kommt zur Zeit als Push und als Chat-Nachricht, einmal, und ist danach gesendet", async () => {
    const t = await setup();
    const { reminder } = t.services.reminders.create(
      { text: "Müll rausstellen", date: "2027-02-01", time: "19:00" },
      winter("2027-01-31T10:00"),
    );
    await t.services.notifications.tick(winter("2027-02-01T18:59"));
    expect(t.sent).toHaveLength(0);
    await t.services.notifications.tick(winter("2027-02-01T19:00"));
    await t.services.notifications.tick(winter("2027-02-01T19:01"));
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.body).toBe("Erinnerung: Müll rausstellen");
    expect(t.chatTexts()).toEqual(["Erinnerung: Müll rausstellen"]);
    expect(t.services.reminders.open()).toHaveLength(0);
    expect(reminder.id).toBeTruthy();
  });

  it("zu alte Erinnerungen verfallen still, Vergangenes lässt sich nicht anlegen, Rückgängig geht", async () => {
    const t = await setup();
    expect(() =>
      t.services.reminders.create({ text: "Zu spät", date: "2020-01-01", time: "10:00" }),
    ).toThrow(/Vergangenheit/);
    const r = t.services.reminders.create(
      { text: "Alt", date: "2027-02-01", time: "10:00" },
      winter("2027-01-31T10:00"),
    );
    await t.services.notifications.tick(winter("2027-02-02T10:00"));
    expect(t.sent).toHaveLength(0);
    expect(t.services.reminders.open()).toHaveLength(0);

    const n = t.services.reminders.create(
      { text: "Neu", date: "2027-03-01", time: "10:00" },
      winter("2027-02-01T10:00"),
    );
    const logId = t.services.activity.record({
      tool: "erinnerung_anlegen",
      category: "intern",
      input: {},
      approval: "automatisch",
      summary: "x",
      changes: n.changes,
    });
    t.services.activity.undo(logId);
    expect(t.services.reminders.open()).toHaveLength(0);
    expect(r.reminder.text).toBe("Alt");
  });

  it("der Push nennt den Text der Erinnerung", async () => {
    const t = await setup();
    t.services.reminders.create(
      { text: "Arzt anrufen", date: "2027-02-01", time: "08:00" },
      winter("2027-01-31T10:00"),
    );
    await t.services.notifications.tick(winter("2027-02-01T08:00"));
    expect(t.sent[0]?.body).toContain("Arzt anrufen");
  });
});

describe("Frage zum Essen am Abend", () => {
  it("nur wenn ein Essen geplant und nicht gekocht ist, einmal, mit Chat-Nachricht", async () => {
    const t = await setup();
    await t.services.notifications.tick(winter("2027-02-01T21:30"));
    expect(t.sent).toHaveLength(0);
    const { meal } = t.services.cookbook.addMeal({ date: "2027-02-01", dish: "Erfundene Linsen" });
    await t.services.notifications.tick(winter("2027-02-01T21:29"));
    expect(t.sent).toHaveLength(0);
    await t.services.notifications.tick(winter("2027-02-01T21:30"));
    await t.services.notifications.tick(winter("2027-02-01T21:31"));
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.body).toBe("Hast du heute Erfundene Linsen gekocht?");
    expect(t.chatTexts()[0]).toContain("Erfundene Linsen");
    expect(meal.id).toBeTruthy();
  });

  it("mehrere Essen am Tag: eine Frage nennt alle ungekochten", async () => {
    const t = await setup();
    const c = t.services.cookbook;
    c.addMeal({ date: "2027-02-01", dish: "Erfundenes Curry" });
    c.addMeal({ date: "2027-02-01", dish: "Erfundenes Naanbrot" });
    const { meal } = c.addMeal({ date: "2027-02-01", dish: "Erfundener Kuchen" });
    c.cooked(meal.dish, "2027-02-01");
    await t.services.notifications.tick(winter("2027-02-01T21:30"));
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.body).toBe("Hast du heute Erfundenes Curry und Erfundenes Naanbrot gekocht?");
    expect(t.chatTexts()[0]).toContain("jeweils");
  });

  it("abgehakt oder ausgeschaltet: keine Frage", async () => {
    const t = await setup();
    const { meal } = t.services.cookbook.addMeal({ date: "2027-02-01", dish: "Erfundene Suppe" });
    t.services.cookbook.cooked(meal.dish, "2027-02-01");
    await t.services.notifications.tick(winter("2027-02-01T21:30"));
    expect(t.sent).toHaveLength(0);
    const t2 = await setup();
    t2.services.cookbook.addMeal({ date: "2027-02-01", dish: "Erfundene Suppe" });
    const cur = getSetting(t2.db, "notifications");
    setSetting(t2.db, "notifications", { ...cur, mealAsk: { ...cur.mealAsk, on: false } });
    await t2.services.notifications.tick(winter("2027-02-01T21:30"));
    expect(t2.sent).toHaveLength(0);
  });
});

describe("Gedächtnis-Schutz", () => {
  const ok = (content: string, title = "Auto", topic = "Auto") =>
    checkMemory({ title, topic, content }).ok;

  it("lässt Alltägliches zu", () => {
    expect(ok("Fährt einen erfundenen Kombi, Reifenwechsel im Oktober.")).toBe(true);
    expect(ok("Mama hat am 12. Mai Geburtstag.", "Mama", "Personen")).toBe(true);
    expect(ok("Telefon der Werkstatt: 0123 456789.", "Werkstatt", "Auto")).toBe(true);
  });

  it("lehnt Gesundheit ab", () => {
    expect(ok("Nimmt ein erfundenes Medikament gegen Bluthochdruck.")).toBe(false);
    expect(ok("Hat eine Allergie gegen Nüsse.")).toBe(false);
    expect(ok("Alles ok.", "Arzt", "Gesundheit")).toBe(false);
  });

  it("lehnt Zugangsdaten und Zahlungsdaten ab", () => {
    expect(ok("Das Passwort lautet erfunden123.")).toBe(false);
    expect(ok("PIN: 4711")).toBe(false);
    expect(ok("IBAN DE89 3704 0044 0532 0130 00")).toBe(false);
    expect(ok("Karte 4111 1111 1111 1111")).toBe(false);
    expect(ok("Steuer-ID merken")).toBe(false);
  });

  it("nach fremdem Text braucht Merken und Erinnern eine Freigabe", () => {
    expect(MAIL_SENSITIVE.has("wissen_merken")).toBe(true);
    expect(MAIL_SENSITIVE.has("erinnerung_anlegen")).toBe(true);
  });
});
