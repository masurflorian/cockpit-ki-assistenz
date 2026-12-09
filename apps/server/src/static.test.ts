import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { testApp } from "./test-helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function webDir() {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-web-"));
  dirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Cockpit</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log('app')");
  return dir;
}

describe("Oberfläche ausliefern", () => {
  it("liefert Startseite, Dateien und für App-Seiten die Startseite", async () => {
    const { app } = await testApp({ webDir: webDir() });
    expect(await (await app.request("/")).text()).toContain("<title>Cockpit</title>");
    expect(await (await app.request("/assets/app.js")).text()).toContain("console.log");
    // Seite der App (wird im Browser geroutet) → Startseite
    expect(await (await app.request("/kalender")).text()).toContain("<title>Cockpit</title>");
  });

  it("ersetzt API-Adressen nie durch die Startseite", async () => {
    const { app } = await testApp({ webDir: webDir() });
    const unknown = await app.request("/api/gibtsnicht");
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).not.toContain("<title>");
    expect((await app.request("/api/health")).status).toBe(200);
  });

  it("liefert ohne webDir nur die API", async () => {
    const { app } = await testApp();
    expect((await app.request("/")).status).toBe(404);
  });

  it("Konfiguration: Host und Oberfläche", () => {
    expect(loadConfig({ NODE_ENV: "test" }).host).toBe("127.0.0.1");
    expect(loadConfig({ COCKPIT_HOST: "0.0.0.0" }).host).toBe("0.0.0.0");
    expect(loadConfig({ NODE_ENV: "test" }).webDir).toBeUndefined();
    expect(loadConfig({ COCKPIT_WEB_DIR: "/tmp/x" }).webDir).toBe("/tmp/x");
  });
});
