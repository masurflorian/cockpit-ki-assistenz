import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { FakeGoogle } from "./fake.js";
import { htmlToText } from "./gmail.js";

async function connected() {
  const google = new FakeGoogle();
  const ctx = await testApp({ google });
  const { url } = await (await ctx.app.request("/api/google/connect", { method: "POST" })).json();
  await ctx.app.request(
    `/api/google/callback?code=gueltiger-code&state=${new URL(url).searchParams.get("state")}`,
  );
  return { ...ctx, google };
}

describe("Gmail", () => {
  it("sucht und liest Mails; private Mails sind gesperrt, in Suche und beim direkten Lesen", async () => {
    const { services, google } = await connected();
    google.mails.push(
      {
        id: "m1",
        from: "O2 <service@o2.example>",
        subject: "Ihre Kündigung",
        body: "Wir bestätigen Ihre Kündigung zum 31.12.2026.",
      },
      {
        id: "m2",
        from: "Arzt <praxis@example.com>",
        subject: "Befund",
        body: "Ihr Befund liegt vor.",
        labels: ["INBOX", "Label_priv"],
      },
    );
    const hits = await services.gmail.search("kündigung");
    expect(hits.map((h) => h.id)).toEqual(["m1"]);
    expect(hits[0]).toMatchObject({ from: "O2 <service@o2.example>", subject: "Ihre Kündigung" });
    expect(await services.gmail.search("befund")).toEqual([]); // Schutzfilter

    const mail = await services.gmail.read("m1");
    expect(mail.text).toContain("31.12.2026");
    await expect(services.gmail.read("m2")).rejects.toThrow(/gesperrt/);
  });

  it("kürzt lange Mails und wandelt HTML in Text um", async () => {
    const { services, google } = await connected();
    google.mails.push({
      id: "m3",
      from: "a@example.com",
      subject: "Lang",
      body: "x".repeat(10_000),
    });
    const m = await services.gmail.read("m3", 500);
    expect(m.text).toHaveLength(500);
    expect(m.truncated).toBe(true);
    expect(
      htmlToText(
        "<style>a{}</style><p>Hallo&nbsp;<b>Welt</b></p><script>böse()</script><p>Zweite &amp; letzte</p>",
      ),
    ).toBe("Hallo Welt\n\nZweite & letzte");
  });

  it("Digest: nur Hauptposteingang, ohne private, mit Text", async () => {
    const { services, google } = await connected();
    google.mails.push(
      { id: "a", from: "Bank <b@example.com>", subject: "Neue Rechnung", body: "Betrag 12 €" },
      {
        id: "b",
        from: "Shop <s@example.com>",
        subject: "Angebote",
        body: "Sale",
        labels: ["INBOX", "CATEGORY_PROMOTIONS"],
      },
      {
        id: "c",
        from: "Arzt <p@example.com>",
        subject: "Privat",
        body: "geheim",
        labels: ["INBOX", "Label_priv"],
      },
    );
    const d = await services.gmail.digest();
    expect(d.map((m) => m.id)).toEqual(["a"]);
    expect(d[0]?.text).toBe("Betrag 12 €");
  });

  it("legt Entwürfe an (nie Senden), mit Verlauf bei Antworten, Umlauten und geschützten Kopfzeilen", async () => {
    const { services, google } = await connected();
    google.mails.push({
      id: "m1",
      from: "O2 <service@o2.example>",
      subject: "Ihre Kündigung",
      body: "Bestätigt.",
      threadId: "t9",
    });
    const r = await services.gmail.createDraft({
      to: "service@o2.example",
      subject: "Kündigung bestätigt?\r\nBcc: boese@example.com",
      text: "Guten Tag,\nbitte bestätigen. Grüße",
      replyToId: "m1",
    });
    expect(r.threadId).toBe("t9");
    expect(google.drafts).toHaveLength(1);
    expect(google.calls.some((c) => c.includes("/send"))).toBe(false);
    const raw = Buffer.from(google.drafts[0]?.raw ?? "", "base64url").toString("utf8");
    expect(raw).toContain("To: service@o2.example");
    expect(raw).toMatch(/Subject: =\?UTF-8\?B\?/); // Umlaut im Betreff kodiert
    expect(raw).not.toMatch(/^Bcc:/m); // eingeschmuggelte Zeile ist keine eigene Kopfzeile
    expect(
      Buffer.from(raw.split("\r\n\r\n")[1]?.replace(/\r\n/g, "") ?? "", "base64").toString("utf8"),
    ).toContain("Grüße");
    await expect(
      services.gmail.createDraft({ to: "kein-mensch", subject: "x", text: "y" }),
    ).rejects.toThrow(/Empfänger/);
  });
});
