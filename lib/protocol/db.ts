import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isHostedOnVercel, ledgerPath } from "./paths";
import { DatabaseSync } from "node:sqlite";

let connection: DatabaseSync | undefined;

export class ProtocolStorageUnavailable extends Error {
  constructor() {
    super("Protocol records require a backend with persistent storage. This Vercel deployment has no shared protocol ledger.");
  }
}

// Stateful protocol workers must share the same durable ledger.
export function getProtocolDb(): DatabaseSync {
  // Vercel's writable filesystem is scratch space scoped to one function instance.
  if (isHostedOnVercel()) throw new ProtocolStorageUnavailable();
  if (connection) return connection;
  const file = ledgerPath();
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  connection = db;
  return db;
}
