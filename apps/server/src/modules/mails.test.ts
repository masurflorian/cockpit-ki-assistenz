import { describe, expect, it } from "vitest";
import { buildTools } from "../chat/tools.js";
import { FakeGoogle, type FakeMail } from "../google/fake.js";
import { testApp } from "../test-helpers.js";

// Nur erfundene Mails, nie echtes Google
const mail = (id: string, o: Partial<FakeMail> = {}): FakeMail => ({
  id,
  from: "Erfundene Stadtwerke <info@stadtwerke.example>",
  subject: `Betreff ${id}`,
  body: `Text ${id}`,
  date: new Date(Date.now() - 3600_000).toISOString(),
  labels: ["INBOX", "UNREAD"],
  ...o,
});

async function connected() {
  const google = new FakeGoogle();
  const t = await testApp({ google });
  const { url } = await (await t.app.request("/api/google/connect", { method: "POST" })).json();
  const state = new URL(url).searchParams.get("state") ?? "";
  await t.app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
  return { ...t, google };
}

const json = async (r: Response) => r.json();

describe("Mails abrufen", () => {
  it("Erstabruf: Posteingang ohne Private und Werbung, danach über den Verlauf", async () => {
    const { app, google, services } = await connected();
    google.mails.push(
      mail("a"),
      mail("b", { labels: ["INBOX"] }),
      mail("p", { labels: ["INBOX", "Label_priv"] }),
      mail("w", { labels: ["INBOX", "CATEGORY_PROMOTIONS"] }),
    );
    expect(await services.mails.sync({ force: true })).toBe(2);
    const list = (await json(await app.request("/api/mails"))) as {
      subject: string;
      read: boolean;
    }[];
    expect(list.map((m) => m.subject).sort()).toEqual(["Betreff a", "Betreff b"]);
    expect(list.find((m) => m.subject === "Betreff b")?.read).toBe(true);

    // Neue Mail über den Verlauf, doppelt Abrufen legt nichts doppelt an
    google.addMail(mail("c"));
    google.addMail(mail("q", { labels: ["INBOX", "Label_priv"] }));
    expect(await services.mails.sync({ force: true })).toBe(1);
    expect(await services.mails.sync({ force: true })).toBe(0);
    expect(google.calls.filter((c) => c.endsWith("/history")).length).toBe(2);
    expect((await json(await app.request("/api/mails"))).length).toBe(3);

    // Zähler im Dock: ungelesene aus einbezogenen Postfächern
    expect((await json(await app.request("/api/zaehler"))).buero).toBe(2);
    const [acc] = await json(await app.request("/api/postfaecher"));
    expect(acc).toMatchObject({ kind: "gmail", name: "Gmail", unread: 2, connected: true });
    await app.request(`/api/postfaecher/${acc.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ include: false }),
    });
    expect((await json(await app.request("/api/zaehler"))).buero).toBe(0);
  });

  it("höchstens 50 je Lauf, der Rest kommt beim nächsten", async () => {
    const { google, services } = await connected();
    await services.mails.sync({ force: true });
    for (let i = 0; i < 60; i++) google.addMail(mail(`n${i}`));
    expect(await services.mails.sync({ force: true })).toBe(50);
    expect(await services.mails.sync({ force: true })).toBe(10);
  });

  it("zu alter Verlaufsstand: Rückfall auf Abfrage nach Datum", async () => {
    const { google, services } = await connected();
    await services.mails.sync({ force: true });
    google.addMail(mail("x"));
    google.historyFloor = 10_000;
    expect(await services.mails.sync({ force: true })).toBe(1);
    expect(google.calls.some((c) => c.endsWith("/messages"))).toBe(true);
  });

  it("öffnen holt den Text frisch und markiert gelesen; ohne Google kein Abruf", async () => {
    const { app, google, services } = await connected();
    google.mails.push(mail("a", { body: "Erfundener Text" }));
    await services.mails.sync({ force: true });
    const [m] = await json(await app.request("/api/mails"));
    const detail = await json(await app.request(`/api/mails/${m.id}`));
    expect(detail).toMatchObject({ text: "Erfundener Text", read: true });
    expect((await json(await app.request("/api/zaehler"))).buero).toBe(0);
    // Inzwischen in Gmail gelöscht
    google.mails.length = 0;
    expect((await app.request(`/api/mails/${m.id}`)).status).toBe(404);

    const plain = await testApp({ google: new FakeGoogle() });
    expect(await plain.services.mails.sync({ force: true })).toBe(0);
    expect(await json(await plain.app.request("/api/postfaecher"))).toEqual([]);
  });

  it("Zugriff „Nur Absender“ und „Nichts“ gelten für die Werkzeuge", async () => {
    const t = await connected();
    const { app, google, services } = t;
    google.mails.push(mail("a"));
    await services.mails.sync({ force: true });
    const [acc] = await json(await app.request("/api/postfaecher"));
    const tools = buildTools({ services, db: t.db, sessionId: "s1", taint: { mail: false } });
    // biome-ignore lint/suspicious/noExplicitAny: Werkzeuge direkt aufrufen
    const run = (name: keyof typeof tools, input: unknown): Promise<any> =>
      // biome-ignore lint/suspicious/noExplicitAny: siehe oben
      (tools[name] as any).execute(input, { toolCallId: "t", messages: [] });

    services.mails.updateAccount(acc.id, { access: "kopf" });
    const hits = await run("mails_suchen", { suche: "Betreff" });
    expect(hits.treffer[0]).toMatchObject({ betreff: "Betreff a" });
    expect(hits.treffer[0].vorschau).toBeUndefined();
    await expect(run("mail_lesen", { id: "a" })).rejects.toThrow(/nur Absender und Betreff/);
    await expect(
      run("mail_entwurf_anlegen", { an: "x@example.com", betreff: "Re", text: "Hallo" }),
    ).rejects.toThrow(/keine Entwürfe/);

    services.mails.updateAccount(acc.id, { access: "nichts" });
    await expect(run("mails_suchen", { suche: "Betreff" })).rejects.toThrow(/gesperrt/);
    expect(google.drafts).toEqual([]);
  });
});
