import type { Hex, Address } from "viem";
import type { DatabaseSync } from "node:sqlite";
import { getProtocolDb } from "../protocol/db";
import type { AssetChain, AssetKind, AssetOperation, AssetStatus } from "./types";

export interface AssetRow {
  id: Hex;
  deployment: Hex;
  chain: AssetChain;
  kind: AssetKind;
  owner: Address;
  recipient: Address;
  nonce: Hex;
  binding: Hex;
  amount_ref: Hex;
  public_units: string;
  input_tag: Hex;
  status: AssetStatus;
  source_tx: Hex | null;
  submitted_tx: Hex | null;
  settlement_tx: Hex | null;
  destination_tx: Hex | null;
  created_at: string;
  updated_at: string;
  error: string | null;
}

const prepared = new WeakSet<DatabaseSync>();
export function assetDb() {
  const db = getProtocolDb();
  if (!prepared.has(db)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS asset_ciphers(ref TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS asset_operations(
        id TEXT PRIMARY KEY, deployment TEXT NOT NULL, chain INTEGER NOT NULL, kind TEXT NOT NULL,
        owner TEXT NOT NULL, recipient TEXT NOT NULL, nonce TEXT NOT NULL, binding TEXT NOT NULL,
        amount_ref TEXT REFERENCES asset_ciphers(ref), public_units TEXT NOT NULL, input_tag TEXT NOT NULL,
        status TEXT NOT NULL, source_tx TEXT, submitted_tx TEXT, settlement_tx TEXT, destination_tx TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, error TEXT,
        UNIQUE(deployment,chain,owner,nonce));
      CREATE INDEX IF NOT EXISTS asset_by_recipient ON asset_operations(deployment,recipient,created_at);
      CREATE INDEX IF NOT EXISTS asset_by_owner ON asset_operations(deployment,owner,created_at);
      CREATE TABLE IF NOT EXISTS asset_grants(operation_id TEXT REFERENCES asset_operations(id),
        reader TEXT NOT NULL, purpose TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY(operation_id,reader));
    `);
    prepared.add(db);
  }
  return db;
}
export function byId(id: Hex) {
  return assetDb().prepare("SELECT * FROM asset_operations WHERE id=?").get(id) as unknown as
    | AssetRow
    | undefined;
}
export function byNonce(deployment: Hex, chain: number, owner: Address, nonce: Hex) {
  return assetDb()
    .prepare("SELECT * FROM asset_operations WHERE deployment=? AND chain=? AND owner=? AND nonce=?")
    .get(deployment, chain, owner, nonce) as unknown as AssetRow | undefined;
}
export function recordCipher(ref: Hex, body: string) {
  assetDb().prepare("INSERT OR IGNORE INTO asset_ciphers(ref,body) VALUES(?,?)").run(ref, body);
}
export function readCipher(ref: Hex) {
  const row = assetDb().prepare("SELECT body FROM asset_ciphers WHERE ref=?").get(ref);
  if (typeof row?.body !== "string")
    throw new Error("Encrypted record unavailable. Restore the matching asset database.");
  return row.body;
}
export function publicOperation(row: AssetRow, viewer: Address = row.owner): AssetOperation {
  const sender = viewer.toLowerCase() === row.owner;
  const pending =
    (row.status === "awaiting wallet" && row.submitted_tx !== null) || (!sender && row.status === "failed");
  return {
    id: row.id,
    kind: row.kind,
    owner: row.owner,
    recipient: row.recipient,
    chain: row.chain,
    destination: row.kind === "bridge" ? (row.chain === 31337 ? 31338 : 31337) : row.chain,
    status: pending ? "pending" : row.status,
    sourceTx: row.source_tx,
    settlementTx: row.settlement_tx,
    destinationTx: row.destination_tx,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    error: sender ? row.error : null,
  };
}
export function history(deployment: Hex, owner: Address) {
  const rows = assetDb()
    .prepare(
      `SELECT * FROM asset_operations WHERE deployment=? AND
    (owner=? OR (recipient=? AND source_tx IS NOT NULL)) ORDER BY created_at DESC LIMIT 100`,
    )
    .all(deployment, owner, owner);
  return (rows as unknown as AssetRow[]).map((row) => publicOperation(row, owner));
}

export function operatorQueue(deployment: Hex, viewer: Address) {
  const rows = assetDb()
    .prepare(
      `SELECT * FROM asset_operations WHERE deployment=? AND source_tx IS NOT NULL
      AND status='pending' ORDER BY created_at LIMIT 100`,
    )
    .all(deployment) as unknown as AssetRow[];
  return rows.map((row) => publicOperation(row, viewer));
}
