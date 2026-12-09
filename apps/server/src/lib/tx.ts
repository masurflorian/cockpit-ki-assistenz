import type { Db } from "../db/index.js";

/**
 * Führt fn in einer Transaktion aus. better-sqlite3 verschachtelt automatisch über Savepoints,
 * daher dürfen Services sich gegenseitig innerhalb einer Transaktion aufrufen.
 */
export function inTx<T>(db: Db, fn: () => T): T {
  return db.$client.transaction(fn)();
}

export const newId = () => crypto.randomUUID();
