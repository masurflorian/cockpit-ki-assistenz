import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as sqliteVec from "sqlite-vec";
import * as schema from "./schema.js";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

function pendingMigrations(sqlite: Database.Database): number {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8"));
  const total: number = journal.entries.length;
  const hasTable = sqlite
    .prepare("select 1 from sqlite_master where type='table' and name='__drizzle_migrations'")
    .get();
  if (!hasTable) return total;
  const { n } = sqlite.prepare("select count(*) as n from __drizzle_migrations").get() as {
    n: number;
  };
  return total - n;
}

/**
 * Öffnet die Datenbank, lädt sqlite-vec und führt ausstehende Migrationen aus.
 * Vor einer Migration auf einer bestehenden Datei wird eine Sicherungskopie angelegt.
 * dataDir ":memory:" für Tests.
 */
export async function openDb(dataDir: string): Promise<Db> {
  let file = ":memory:";
  if (dataDir !== ":memory:") {
    mkdirSync(dataDir, { recursive: true });
    file = join(dataDir, "cockpit.sqlite");
  }
  const existed = file !== ":memory:" && existsSync(file);
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqliteVec.load(sqlite);

  if (existed && pendingMigrations(sqlite) > 0) {
    const backupDir = join(dataDir, "backups");
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await sqlite.backup(join(backupDir, `vor-migration-${stamp}.sqlite`));
  }

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });
  return db as Db;
}
