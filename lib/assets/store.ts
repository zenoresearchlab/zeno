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
      CREATE TABLE IF NOT EXISTS asset_disclosure_audit(
        id INTEGER PRIMARY KEY, recorded_at INTEGER NOT NULL,
        event TEXT NOT NULL CHECK(event IN ('balance_read','amount_read','grant','revoke')),
        deployment TEXT NOT NULL, chain INTEGER NOT NULL, actor_chain INTEGER NOT NULL,
        actor TEXT NOT NULL, subject TEXT NOT NULL, reader TEXT NOT NULL,
        operation_id TEXT REFERENCES asset_operations(id), commitment TEXT NOT NULL, expires_at INTEGER);
      CREATE INDEX IF NOT EXISTS asset_audit_subject ON asset_disclosure_audit(deployment,subject,id);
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

export function insertPrepared(row: AssetRow, body: string) {
  const db = assetDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = byNonce(row.deployment, row.chain, row.owner, row.nonce);
    if (!existing) {
      recordCipher(row.amount_ref, body);
      db.prepare(`INSERT INTO asset_operations
        (id,deployment,chain,kind,owner,recipient,nonce,binding,amount_ref,public_units,input_tag,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(row.id, row.deployment, row.chain, row.kind, row.owner,
          row.recipient, row.nonce, row.binding, row.amount_ref, row.public_units, row.input_tag, row.status,
          row.created_at, row.updated_at);
    }
    db.exec("COMMIT");
    return existing ?? row;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const checkpointColumns = ["status", "source_tx", "submitted_tx", "settlement_tx", "destination_tx", "updated_at", "error"] as const;
export type AssetCheckpoint = Partial<Pick<AssetRow, typeof checkpointColumns[number]>>;
export type CheckpointGuard = Partial<Pick<AssetRow, "source_tx" | "submitted_tx" | "destination_tx">> & {
  status?: AssetStatus | AssetStatus[];
};

export function update(id: Hex, values: AssetCheckpoint, guard: CheckpointGuard = {}) {
  const columns = checkpointColumns.filter(column => values[column] !== undefined);
  const args = columns.map(column => values[column] ?? null);
  const conditions = ["id=?"];
  args.push(id);
  for (const column of ["source_tx", "submitted_tx", "destination_tx"] as const) {
    if (guard[column] === undefined) continue;
    conditions.push(column + " IS ?");
    args.push(guard[column] ?? null);
  }
  if (guard.status) {
    const states = Array.isArray(guard.status) ? guard.status : [guard.status];
    conditions.push("status IN (" + states.map(() => "?").join(",") + ")");
    args.push(...states);
  }
  assetDb().prepare("UPDATE asset_operations SET " + columns.map(column => column + "=?").join(",") +
    " WHERE " + conditions.join(" AND ")).run(...args);
}

type AuditEntry = {
  event: "balance_read" | "amount_read" | "grant" | "revoke";
  deployment: Hex;
  chain: AssetChain;
  actorChain: number;
  actor: Address;
  subject: Address;
  reader: Address;
  operationId: Hex | null;
  commitment: Hex;
  expiresAt: number | null;
};

function appendDisclosureAudit(entry: AuditEntry) {
  const inserted = assetDb().prepare(`
    INSERT INTO asset_disclosure_audit
      (recorded_at,event,deployment,chain,actor_chain,actor,subject,reader,operation_id,commitment,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    Date.now(), entry.event, entry.deployment, entry.chain, entry.actorChain, entry.actor,
    entry.subject, entry.reader, entry.operationId, entry.commitment, entry.expiresAt,
  );
  if (inserted.changes !== 1) throw new Error("Asset disclosure audit unavailable.");
}

export function auditBalanceRead(deployment: Hex, chain: AssetChain, wallet: Address, commitment: Hex) {
  appendDisclosureAudit({
    event: "balance_read", deployment, chain, actorChain: chain, actor: wallet,
    subject: wallet, reader: wallet, operationId: null, commitment, expiresAt: null,
  });
}

type TransferAccess =
  | { event: "amount_read" }
  | { event: "grant"; reader: Address; expiresAt: number }
  | { event: "revoke"; reader: Address };

export function recordTransferAccess(
  row: AssetRow, actor: Address, actorChain: number, access: TransferAccess,
) {
  const db = assetDb();
  const reader = access.event === "amount_read" ? actor : access.reader;
  let expiresAt: number | null = null;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (access.event === "grant") {
      expiresAt = access.expiresAt;
      db.prepare(`INSERT INTO asset_grants(operation_id,reader,purpose,expires_at) VALUES(?,?,'transfer amount',?)
        ON CONFLICT(operation_id,reader) DO UPDATE SET expires_at=excluded.expires_at,purpose=excluded.purpose`)
        .run(row.id, reader, expiresAt);
    } else if (access.event === "revoke") {
      const removed = db.prepare("DELETE FROM asset_grants WHERE operation_id=? AND reader=? RETURNING expires_at")
        .get(row.id, reader);
      if (!removed) {
        db.exec("COMMIT");
        return;
      }
      expiresAt = Number(removed.expires_at);
    } else if (reader !== row.owner && reader !== row.recipient) {
      // An owner may revoke or shorten a grant while the KMS is opening the amount.
      // Serialize the final grant check and the release record with permission changes.
      const grant = db.prepare(`SELECT expires_at FROM asset_grants
        WHERE operation_id=? AND reader=? AND purpose='transfer amount' AND expires_at>?`)
        .get(row.id, reader, Date.now());
      if (!grant) throw new Error("A current transfer amount grant is required.");
      expiresAt = Number(grant.expires_at);
    }
    appendDisclosureAudit({
      event: access.event, deployment: row.deployment, chain: row.chain, actorChain, actor,
      subject: row.owner, reader, operationId: row.id, commitment: row.amount_ref, expiresAt,
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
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
