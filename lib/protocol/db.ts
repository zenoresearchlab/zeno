import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { ledgerPath } from "./paths";
import { DatabaseSync } from "node:sqlite";

let connection: DatabaseSync | undefined;

// All workers sharing this volume must see the same sessions and protocol history.
export function getProtocolDb(): DatabaseSync {
  if (connection) return connection;
  const file = ledgerPath();
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  connection = db;
  return db;
}
