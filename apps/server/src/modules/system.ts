import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from "node:fs";
import { join } from "node:path";

/** Startzeit des Prozesses (für „Neustart“ in den Einstellungen) */
export const STARTED_AT = new Date().toISOString();

function version(): string {
  try {
    const raw = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
    return (JSON.parse(raw) as { version?: string }).version ?? "–";
  } catch {
    return "–";
  }
}

/** Jüngste Datei in data/backups/ (vor Migrationen) oder null */
function latestBackup(dataDir: string): string | null {
  const dir = join(dataDir, "backups");
  try {
    if (!existsSync(dir)) return null;
    const times = readdirSync(dir).map((f) => statSync(join(dir, f)).mtimeMs);
    return times.length === 0 ? null : new Date(Math.max(...times)).toISOString();
  } catch {
    return null;
  }
}

/** Zustand des Servers zum Lesen. Nichts davon ändert etwas. */
export function systemInfo(opts: {
  dataDir: string;
  google: boolean;
  startedAt: number;
  preview?: boolean;
  websearch?: boolean;
  websearchUsage?: { used: number; limit: number };
}) {
  let diskUsed: number | null = null;
  let diskTotal: number | null = null;
  if (opts.dataDir !== ":memory:") {
    try {
      const fs = statfsSync(opts.dataDir);
      diskTotal = fs.blocks * fs.bsize;
      diskUsed = (fs.blocks - fs.bfree) * fs.bsize;
    } catch {
      /* Speicher unbekannt: die Oberfläche zeigt „–“ */
    }
  }
  return {
    reachableMs: Math.max(0, Math.round(performance.now() - opts.startedAt)),
    backupAt: opts.dataDir === ":memory:" ? null : latestBackup(opts.dataDir),
    restartedAt: STARTED_AT,
    preview: opts.preview ?? false,
    google: opts.google,
    websearch: opts.websearch ?? false,
    websearchUsage: opts.websearchUsage ?? null,
    diskUsed,
    diskTotal,
    version: version(),
  };
}
