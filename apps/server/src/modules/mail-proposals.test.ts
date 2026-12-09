import { describe, expect, it } from "vitest";
import { FakeGoogle, type FakeMail } from "../google/fake.js";
import { type MailClassifier, parseVerdict } from "../lib/mail-ai.js";
import { quoteFound, resolveDate, resolveTime } from "../lib/mail-dates.js";
import { testApp } from "../test-helpers.js";

// Nur erfundene Mails, nie echtes Google, nie echtes Modell

describe("Datum aus dem Zitat", () => {
  // Bezugsdatum: Mittwoch, 18.11.2026
  const ref = "2026-11-18";
  it("erkennt Schreibweisen und rechnet selbst", () => {
    expect(resolveDate("bis 30.11.2026", ref)).toBe("2026-11-30");
    expect(resolveDate("bis zum 30.11.", ref)).toBe("2026-11-30");
    expect(resolveDate("am 15.01.", ref)).toBe("2027-01-15");
    expect(resolveDate("bis 30. November", ref)).toBe("2026-11-30");
    expect(resolveDate("am 3. Dez. 2026", ref)).toBe("2026-12-03");
    expect(resolveDate("bis Freitag", ref)).toBe("2026-11-20");
    expect(resolveDate("am Mittwoch", ref)).toBe("2026-11-25");
    expect(resolveDate("bis morgen", ref)).toBe("2026-11-19");
    expect(resolveDate("Samstag, 12.12., um 14 Uhr", ref)).toBe("2026-12-12");
  });

  it("Unklares, Ungültiges und Vergangenes ergibt kein Datum", () => {
    expect(resolveDate("bald", ref)).toBeNull();
    expect(resolveDate("am 31.02.2027", ref)).toBeNull();
    expect(resolveDate("zwischen 1.12. und 5.12.", ref)).toBeNull();
    expect(resolveDate("Freitag, 12.12.", ref)).toBeNull(); // 12.12.2026 ist ein Samstag
    expect(resolveDate("am 01.03.2025", ref)).toBeNull();
    expect(resolveDate("Montag oder Dienstag", ref)).toBeNull();
    expect(resolveDate("in 3 Tagen", ref)).toBeNull();
  });

  it("Uhrzeit und Zitat-Prüfung", () => {
    expect(resolveTime("um 14 Uhr")).toBe("14:00");
    expect(resolveTime("ab 9.30 Uhr")).toBe("09:30");
    expect(resolveTime("18:45")).toBe("18:45");
    expect(resolveTime("von 14 bis 16 Uhr")).toBe("14:00");
    expect(resolveTime("9.30-11 Uhr")).toBe("09:30");
    expect(resolveTime("14 Uhr oder 16 Uhr")).toBeNull();
    expect(resolveTime("am 12.12.")).toBeNull();
    expect(quoteFound("bis  30.11.", "Bitte zahlen Sie bis 30.11. den Betrag")).toBe(true);
    expect(quoteFound("bis 31.11.", "Bitte zahlen Sie bis 30.11. den Betrag")).toBe(false);
  });
});

const mail = (id: string, o: Partial<FakeMail> = {}): FakeMail => ({
  id,
  from: "Erfundene Stadtwerke <info@stadtwerke.example>",
  subject: `Betreff ${id}`,
  body: `Text ${id}`,
  date: "2026-11-18T08:00:00.000Z",
  labels: ["INBOX", "UNREAD"],
  ...o,
});

/** Modell-Attrappe: liefert feste Vorschläge, darunter ein erfundenes Zitat */
const classifier: MailClassifier = {
  async classify() {
    return parseVerdict({
      kurzfassung: "Abrechnung und Probe",
      wichtig: true,
      grund: "Zahlung",
      vorschlaege: [
        { art: "frist", titel: "Abrechnung bezahlen", zitat: "bis 30.11." },
        { art: "termin", titel: "Zusatzprobe", zitat: "Samstag, 12.12., um 14 Uhr" },
        // Datum steht so nicht im Text: wird Todo ohne Datum
        { art: "frist", titel: "Zählerstand melden", zitat: "bis 01.12." },
      ],
    });
  },
};

async function setup() {
  const google = new FakeGoogle();
  const t = await testApp({ google, mailClassifier: classifier });
  const { url } = await (await t.app.request("/api/google/connect", { method: "POST" })).json();
  const state = new URL(url).searchParams.get("state") ?? "";
  await t.app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
  google.mails.push(
    mail("a", {
      body: "Bitte zahlen Sie bis 30.11. den Betrag. Zusatzprobe am Samstag, 12.12., um 14 Uhr.",
    }),
  );
  await t.services.mails.sync({ force: true });
  return { ...t, google };
}

const post = (path: string) => ({ method: "POST" as const, path });

describe("Vorschläge aus Mails", () => {
  it("Datum nur aus geprüftem Zitat, sonst Todo ohne Datum", async () => {
    const t = await setup();
    const list = await (await t.app.request("/api/mail-vorschlaege")).json();
    expect(list).toHaveLength(3);
    const by = (title: string) => list.find((p: { title: string }) => p.title === title);
    expect(by("Abrechnung bezahlen")).toMatchObject({ kind: "frist", date: "2026-11-30" });
    expect(by("Abrechnung bezahlen").label).toBe(
      "Frist „Abrechnung bezahlen“ bis Mo 30.11.: Todo und ganztägigen Termin eintragen?",
    );
    expect(by("Zusatzprobe")).toMatchObject({ kind: "termin", date: "2026-12-12", time: "14:00" });
    expect(by("Zählerstand melden")).toMatchObject({ kind: "todo", date: null, quote: "" });
    expect(by("Zählerstand melden").label).toContain("Datum nicht sicher erkannt");
    expect(by("Abrechnung bezahlen").subject).toBe("Betreff a");
  });

  it("Ja legt Todo und ganztägigen Termin an, rückgängig möglich; Nein ändert nichts", async () => {
    const t = await setup();
    const list = await (await t.app.request("/api/mail-vorschlaege")).json();
    const frist = list.find((p: { kind: string }) => p.kind === "frist");
    const termin = list.find((p: { kind: string }) => p.kind === "termin");
    const todo = list.find((p: { kind: string }) => p.kind === "todo");

    const yes = await (
      await t.app.request(`/api/mail-vorschlaege/${frist.id}/ja`, post(""))
    ).json();
    expect(yes.status).toBe("ja");
    const todos = t.services.todos.list({ limit: 50 });
    expect(todos.find((x) => x.title === "Abrechnung bezahlen")).toMatchObject({
      dueDate: "2026-11-30",
      source: "mail",
    });
    const ev = t.services.events.get(yes.result.eventId);
    expect(ev).toMatchObject({ title: "Frist: Abrechnung bezahlen", allDay: true });
    // Zweites Ja: nichts doppelt
    await t.app.request(`/api/mail-vorschlaege/${frist.id}/ja`, post(""));
    expect(t.services.todos.list({ limit: 50 })).toHaveLength(todos.length);
    // Rückgängig über die Aktivität
    t.services.activity.undo(yes.result.logId);
    expect(
      t.services.todos.list({ limit: 50 }).some((x) => x.title === "Abrechnung bezahlen"),
    ).toBe(false);

    const tr = await (
      await t.app.request(`/api/mail-vorschlaege/${termin.id}/ja`, post(""))
    ).json();
    expect(t.services.events.get(tr.result.eventId)).toMatchObject({
      title: "Zusatzprobe",
      startDate: "2026-12-12",
      startTime: "14:00",
    });

    const no = await (
      await t.app.request(`/api/mail-vorschlaege/${todo.id}/nein`, post(""))
    ).json();
    expect(no.status).toBe("nein");
    expect((await t.app.request(`/api/mail-vorschlaege/${todo.id}/ja`, post(""))).status).toBe(409);
    expect(await (await t.app.request("/api/mail-vorschlaege")).json()).toHaveLength(0);

    // Mail-Detail zeigt sie mit Stand
    const [m] = t.services.mails.list();
    const detail = await (await t.app.request(`/api/mails/${m?.id}`)).json();
    expect(detail.proposals.map((p: { status: string }) => p.status).sort()).toEqual([
      "ja",
      "ja",
      "nein",
    ]);
  });

  it("keine Vorschläge bei „Nur Absender“ und bei „nie wichtig“", async () => {
    const google = new FakeGoogle();
    const t = await testApp({ google, mailClassifier: classifier });
    const { url } = await (await t.app.request("/api/google/connect", { method: "POST" })).json();
    const state = new URL(url).searchParams.get("state") ?? "";
    await t.app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
    await t.services.mails.sync({ force: true });
    const acc = t.services.mails.accounts()[0];
    t.services.mails.updateAccount(acc?.id ?? "", { access: "kopf" });
    google.addMail(mail("k", { body: "bis 30.11." }));
    await t.services.mails.sync({ force: true });
    t.services.mails.updateAccount(acc?.id ?? "", { access: "lesen" });
    t.services.mails.setSender("stadtwerke.example", "nie");
    google.addMail(mail("n", { body: "bis 30.11." }));
    await t.services.mails.sync({ force: true });
    expect(t.services.mails.list().every((m) => m.aiState === "fertig")).toBe(true);
    expect(await (await t.app.request("/api/mail-vorschlaege")).json()).toEqual([]);
  });
});
