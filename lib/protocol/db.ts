import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

let connection: DatabaseSync | undefined;

// All workers sharing this volume must see the same sessions and protocol history.
export function getProtocolDb(): DatabaseSync {
  if (connection) return connection;
  const file = process.env.ZENO_DB_PATH || resolve(".zeno", "protocol.sqlite");
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  connection = db;
  return db;
}
