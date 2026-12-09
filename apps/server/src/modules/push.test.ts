import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { isPushEndpoint, type PushSender } from "./push.js";

const APPLE = "https://web.push.apple.com/QWxs-abc";
const sub = (endpoint = APPLE) => ({
  endpoint,
  keys: { p256dh: "BPublicKeyAAAA", auth: "authAAAA" },
  label: "iPhone, Home-Bildschirm-App",
});
const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("Benachrichtigungen (Web Push)", () => {
  it("erzeugt beim ersten Aufruf Schlüssel, speichert den privaten Teil verschlüsselt und bleibt dabei", async () => {
    const { app, db } = await testApp();
    const first = await (await app.request("/api/push/status")).json();
    expect(first.configured).toBe(true);
    expect(first.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(first.devices).toEqual([]);
    const second = await (await app.request("/api/push/status")).json();
    expect(second.publicKey).toBe(first.publicKey);
    const raw = db.$client.prepare("select value_json from settings where key = 'push'").get() as {
      value_json: string;
    };
    // der private Schlüssel steht nicht im Klartext in der Datenbank
    const stored = JSON.parse(raw.value_json) as { privateKeyEnc: string };
    expect(stored.privateKeyEnc.split(".")).toHaveLength(3);
  });

  it("meldet ein Gerät an, ersetzt es bei gleicher Adresse und entfernt es wieder", async () => {
    const { app } = await testApp();
    const a = await (await app.request("/api/push/abo", post(sub()))).json();
    expect(a.label).toBe("iPhone, Home-Bildschirm-App");
    await app.request("/api/push/abo", post({ ...sub(), label: "Neu" }));
    const status = await (await app.request("/api/push/status")).json();
    expect(status.devices).toHaveLength(1);
    expect(status.devices[0].label).toBe("Neu");
    expect((await app.request(`/api/push/geraete/${a.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/push/geraete/${a.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("nimmt nur Adressen echter Push-Dienste an (kein Versand an beliebige Server)", async () => {
    const { app } = await testApp();
    for (const bad of ["http://web.push.apple.com/x", "https://evil.example.com/x", "kein-link"]) {
      expect((await app.request("/api/push/abo", post(sub(bad)))).status).toBe(400);
    }
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/x")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com.evil.com/x")).toBe(false);
  });

  it("Testmeldung: Versand an alle Geräte mit Titel, Text und Zielseite; ungültige Abos verschwinden", async () => {
    const sent: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
    const sender: PushSender = {
      async send(target, payload) {
        sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
        if (target.endpoint.includes("tot")) return { status: 410 };
        if (target.endpoint.includes("kaputt")) return { status: 500 };
        return { status: 201 };
      },
    };
    const { app } = await testApp({ pushSender: sender });
    await app.request("/api/push/abo", post(sub(APPLE)));
    await app.request("/api/push/abo", post(sub("https://web.push.apple.com/tot")));
    await app.request("/api/push/abo", post(sub("https://web.push.apple.com/kaputt")));

    const result = await (await app.request("/api/push/test", { method: "POST" })).json();
    expect(result).toEqual({ sent: 1, removed: 1, failed: 1 });
    expect(sent).toHaveLength(3);
    expect(sent[0]?.payload).toMatchObject({
      title: "Cockpit",
      url: "/einstellungen/benachrichtigungen",
    });
    expect(sent[0]?.payload.body).toContain("Testmeldung");

    const status = await (await app.request("/api/push/status")).json();
    expect(status.devices).toHaveLength(2); // das tote Abo wurde entfernt
    const ok = status.devices.find((d: { lastSuccessAt: string | null }) => d.lastSuccessAt);
    expect(ok).toBeTruthy();
    const bad = status.devices.find((d: { lastError: string | null }) => d.lastError);
    expect(bad.lastError).toContain("500");
  });

  it("ohne Schlüssel in der Konfiguration: nicht eingerichtet statt Absturz", async () => {
    const { app } = await testApp({ googleConfigured: false });
    const status = await (await app.request("/api/push/status")).json();
    expect(status).toMatchObject({ configured: false, publicKey: null });
    expect((await app.request("/api/push/abo", post(sub()))).status).toBe(503);
  });
});
