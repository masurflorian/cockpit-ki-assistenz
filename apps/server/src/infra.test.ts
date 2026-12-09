import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { tailscaleAuth } from "./auth.js";
import { createChatModel } from "./chat/model.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db/index.js";
import { settings } from "./db/schema.js";
import { getSetting, setSetting } from "./settings.js";

describe("Konfiguration", () => {
  it("verlangt Tailscale in Produktion, auch ohne Variable", () => {
    expect(loadConfig({}).requireTailscale).toBe(true);
    expect(
      loadConfig({ NODE_ENV: "production", COCKPIT_REQUIRE_TAILSCALE: "false" }).requireTailscale,
    ).toBe(true);
    expect(loadConfig({ NODE_ENV: "development" }).requireTailscale).toBe(false);
  });

  it("Vorschau-Modus nur mit COCKPIT_PREVIEW=1", () => {
    expect(loadConfig({}).preview).toBe(false);
    expect(loadConfig({ COCKPIT_PREVIEW: "1" }).preview).toBe(true);
  });

  it("Guthaben-Warnschwelle: Standard 1 $, per Umgebungsvariable änderbar", () => {
    expect(loadConfig({}).creditWarnUsd).toBe(1);
    expect(loadConfig({ COCKPIT_CREDIT_WARN_USD: "5" }).creditWarnUsd).toBe(5);
  });

  it("begrenzt OpenRouter-Anbieter; leere Liste ergibt kein Modell statt „alle“", () => {
    expect(loadConfig({}).openrouterProviders).toEqual([
      "deepinfra",
      "together",
      "fireworks",
      "nebius",
      "mistral",
    ]);
    const base = { openrouterApiKey: "k", openrouterModel: "m" };
    expect(createChatModel({ ...base, openrouterProviders: [] })).toBeNull();
    expect(createChatModel({ ...base, openrouterProviders: ["deepinfra"] })).not.toBeNull();
  });
});

describe("Tailscale-Zugriffsschutz", () => {
  const app = (allowed: string[]) =>
    new Hono()
      .use(tailscaleAuth({ requireTailscale: true, allowedLogins: allowed }))
      .get("/x", (c) => c.text("ok"));

  it("lässt erlaubten Login durch, unabhängig von Groß-/Kleinschreibung", async () => {
    const res = await app(["ich@example.com"]).request("/x", {
      headers: { "Tailscale-User-Login": "Ich@Example.com" },
    });
    expect(res.status).toBe(200);
  });

  it("lehnt fehlenden oder fremden Login ab", async () => {
    expect((await app(["ich@example.com"]).request("/x")).status).toBe(403);
    const res = await app(["ich@example.com"]).request("/x", {
      headers: { "Tailscale-User-Login": "fremd@example.com" },
    });
    expect(res.status).toBe(403);
  });

  it("lehnt alles ab, wenn keine Logins konfiguriert sind", async () => {
    const res = await app([]).request("/x", { headers: { "Tailscale-User-Login": "x@y.z" } });
    expect(res.status).toBe(403);
  });
});

describe("Datenbank", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("migriert, lädt sqlite-vec und legt Suchtabellen an", async () => {
    const db = await openDb(":memory:");
    const tables = db.$client
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(["todos", "knowledge_fts", "knowledge_vec"]));
  });

  it("öffnet bestehende Datei ohne erneute Migration und ohne Sicherung", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cockpit-"));
    dirs.push(dir);
    (await openDb(dir)).$client.close();
    (await openDb(dir)).$client.close();
    expect(readdirSync(dir)).not.toContain("backups");
  });
});

describe("Einstellungen", () => {
  it("liefert Standard und speichert geprüfte Werte", async () => {
    const db = await openDb(":memory:");
    expect(getSetting(db, "assistant").name).toBe("Frieda");
    setSetting(db, "assistant", {
      name: "Berta",
      tone: "knapp",
      voice: { sendDirect: false, markUncertain: true },
    });
    expect(getSetting(db, "assistant").name).toBe("Berta");
  });

  it("fällt bei kaputten Freigabe-Werten auf 'bestaetigen' zurück", async () => {
    const db = await openDb(":memory:");
    db.insert(settings)
      .values({ key: "approvals", valueJson: '{"destruktiv":"egal"}', updatedAt: "x" })
      .run();
    expect(getSetting(db, "approvals").destruktiv).toBe("bestaetigen");
  });

  it("lehnt ungültige Werte beim Speichern ab", async () => {
    const db = await openDb(":memory:");
    expect(() =>
      setSetting(db, "approvals", {
        destruktiv: "egal" as never,
        aussenwirkung: "bestaetigen",
        struktur: "bestaetigen",
        tools: {},
      }),
    ).toThrow();
  });
});
