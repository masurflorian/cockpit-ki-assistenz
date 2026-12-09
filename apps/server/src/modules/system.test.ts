import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { systemInfo } from "./system.js";

describe("System", () => {
  it("GET /api/system liefert Zustand zum Lesen", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/system");
    expect(res.status).toBe(200);
    const b = (await res.json()) as Record<string, unknown>;
    expect(typeof b.reachableMs).toBe("number");
    expect(b.backupAt).toBeNull();
    expect(typeof b.restartedAt).toBe("string");
    expect(b.google).toBe(false);
    expect(b.diskTotal).toBeNull();
    expect(typeof b.version).toBe("string");
  });

  it("backupAt = jüngste Datei in backups/, Speicher aus dem Datenordner", () => {
    const dir = mkdtempSync(join(tmpdir(), "cockpit-sys-"));
    mkdirSync(join(dir, "backups"));
    writeFileSync(join(dir, "backups", "a.sqlite"), "x");
    const info = systemInfo({ dataDir: dir, google: true, startedAt: performance.now() });
    expect(info.backupAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(info.google).toBe(true);
    expect(info.diskTotal).toBeGreaterThan(0);
    expect(info.diskUsed).toBeLessThanOrEqual(info.diskTotal as number);
  });
});
