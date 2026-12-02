import { randomUUID } from "node:crypto";
import { bindEnginePayload, releaseEngineResult } from "../engine/store";
import { getProtocolDb } from "../protocol/db";
import type { Deployment, Message } from "./types";

function db() {
  const conn = getProtocolDb();
  conn.exec(`
    CREATE TABLE IF NOT EXISTS gateway_messages(id TEXT PRIMARY KEY, owner TEXT NOT NULL,
      payload TEXT NOT NULL, record TEXT NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0, lease TEXT, UNIQUE(owner,payload));
    CREATE INDEX IF NOT EXISTS gateway_owner ON gateway_messages(owner);
    CREATE TABLE IF NOT EXISTS gateway_contracts(owner TEXT NOT NULL, chain INTEGER NOT NULL,
      address TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(owner,chain,address));
  `);
  return conn;
}
export function listMessages(owner: string): Message[] {
  return db()
    .prepare("SELECT record FROM gateway_messages WHERE owner=? ORDER BY rowid DESC")
    .all(owner.toLowerCase())
    .map((row) => JSON.parse(String(row.record)));
}
export function readMessage(owner: string, id: string): Message {
  const row = db()
    .prepare("SELECT record FROM gateway_messages WHERE owner=? AND id=?")
    .get(owner.toLowerCase(), id);
  if (!row) throw new Error("Message unavailable.");
  return JSON.parse(String(row.record));
}
export function upsertMessage(message: Message): Message {
  const owner = message.owner.toLowerCase();
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    database
      .prepare(
        "INSERT INTO gateway_messages(id,owner,payload,record) VALUES(?,?,?,?) ON CONFLICT(owner,payload) DO NOTHING",
      )
      .run(message.id, owner, message.payloadId, JSON.stringify(message));
    const row = database
      .prepare("SELECT record FROM gateway_messages WHERE owner=? AND payload=?")
      .get(owner, message.payloadId);
    const stored: Message = JSON.parse(String(row!.record));
    bindEnginePayload(owner, stored.payloadId, stored.id);
    database.exec("COMMIT");
    return stored;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
export function lockMessage(owner: string, id: string): string {
  const tag = randomUUID(),
    now = Date.now();
  const result = db()
    .prepare(
      "UPDATE gateway_messages SET lease=?,locked_until=? WHERE owner=? AND id=? AND locked_until <= ?",
    )
    .run(tag, now + 120000, owner.toLowerCase(), id, now);
  if (!result.changes) throw new Error("A relay check is already running or the request is unavailable.");
  return tag;
}
export function saveMessage(message: Message, tag: string) {
  message.updatedAt = new Date().toISOString();
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const r = database
      .prepare("UPDATE gateway_messages SET record=? WHERE id=? AND lease=?")
      .run(JSON.stringify(message), message.id, tag);
    if (!r.changes) throw new Error("This recovery attempt was superseded.");
    if (message.status === "Result available" && message.resultDigest)
      releaseEngineResult(message.owner, message.payloadId, message.id, message.resultDigest);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
export function releaseMessage(id: string, tag: string) {
  db().prepare("UPDATE gateway_messages SET lease=NULL,locked_until=0 WHERE id=? AND lease=?").run(id, tag);
}
export function listDeployments(owner: string): Deployment[] {
  return db()
    .prepare("SELECT record FROM gateway_contracts WHERE owner=? ORDER BY rowid DESC")
    .all(owner.toLowerCase())
    .map((row) => JSON.parse(String(row.record)));
}
export function saveDeployment(value: Deployment) {
  db()
    .prepare("INSERT OR IGNORE INTO gateway_contracts(owner,chain,address,record) VALUES(?,?,?,?)")
    .run(value.owner.toLowerCase(), value.chainId, value.address.toLowerCase(), JSON.stringify(value));
}
