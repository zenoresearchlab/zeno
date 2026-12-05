import { createHash, randomUUID } from "node:crypto";
import { getProtocolDb } from "../protocol/db";
import {
  engineContextId,
  type EngineExecution,
  type EngineHistory,
  type EngineOperation,
  type EncryptedPair,
} from "./types";

export class EngineError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function db() {
  const database = getProtocolDb();
  database.exec(`
    CREATE TABLE IF NOT EXISTS engine_payload (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, operation TEXT NOT NULL, key_id TEXT NOT NULL,
      commitment TEXT NOT NULL, a_ref TEXT NOT NULL, b_ref TEXT NOT NULL, a BLOB NOT NULL, b BLOB NOT NULL, at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS engine_message_binding (
      payload_id TEXT PRIMARY KEY REFERENCES engine_payload(id), message_id TEXT NOT NULL UNIQUE, released_digest TEXT
    );
    CREATE INDEX IF NOT EXISTS engine_payload_owner ON engine_payload(owner,at);
    CREATE TABLE IF NOT EXISTS engine_job (
      id TEXT PRIMARY KEY, payload_id TEXT NOT NULL UNIQUE REFERENCES engine_payload(id),
      message_id TEXT, status TEXT NOT NULL, output BLOB, output_digest TEXT, duration_ms REAL, at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS engine_disclosure (
      execution_id TEXT PRIMARY KEY REFERENCES engine_job(id), at TEXT NOT NULL
    );
  `);
  return database;
}

export const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const reference = (hash: string) => `sha256:${hash}`;

export function enginePayloadIdentity(ownerAddress: string, pair: EncryptedPair, a: Uint8Array, b: Uint8Array) {
  const owner = ownerAddress.toLowerCase();
  const ha = digest(a),
    hb = digest(b);
  const commitment = `0x${digest(JSON.stringify(["zeno:bfv-payload:v1", engineContextId, pair.keyId, owner, pair.operation, ha, hb]))}` as const;
  return { ha, hb, commitment };
}

export function savePayload(ownerAddress: string, pair: EncryptedPair, a: Buffer, b: Buffer) {
  const owner = ownerAddress.toLowerCase();
  const { ha, hb, commitment } = enginePayloadIdentity(owner, pair, a, b);
  const database = db();
  const existing = database
    .prepare("SELECT owner, commitment FROM engine_payload WHERE id=?")
    .get(pair.payloadId);
  if (existing) {
    if (existing.owner !== owner || existing.commitment !== commitment)
      throw new EngineError("Payload ID is unavailable.", 409);
    return { payloadId: pair.payloadId, commitment };
  }
  const hour = new Date(Date.now() - 3600000).toISOString();
  const insert = database
    .prepare(
      `INSERT OR IGNORE INTO engine_payload (id,owner,operation,key_id,commitment,a_ref,b_ref,a,b,at)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM engine_payload WHERE owner=? AND at>=?)<60`,
    )
    .run(
      pair.payloadId,
      owner,
      pair.operation,
      pair.keyId,
      commitment,
      reference(ha),
      reference(hb),
      a,
      b,
      new Date().toISOString(),
      owner,
      hour,
    );
  if (!insert.changes) {
    const duplicate = database
      .prepare("SELECT commitment FROM engine_payload WHERE owner=? AND id=?")
      .get(owner, pair.payloadId);
    if (duplicate?.commitment === commitment) return { payloadId: pair.payloadId, commitment };
    throw new EngineError("Payload quota reached or the ID is already in use. Try later.", 429);
  }
  return { payloadId: pair.payloadId, commitment };
}

export function readEnginePayload(owner: string, id: string) {
  const row = db()
    .prepare("SELECT id,operation,key_id,commitment,a_ref,b_ref FROM engine_payload WHERE owner=? AND id=?")
    .get(owner.toLowerCase(), id);
  if (!row) return undefined;
  return {
    id: String(row.id),
    operation: row.operation as EngineOperation,
    keyId: String(row.key_id),
    commitment: row.commitment as `0x${string}`,
    inputRefs: [String(row.a_ref), String(row.b_ref)] as [string, string],
  };
}

// Called inside Gateway's prepare transaction. One immutable payload serves a single request.
export function bindEnginePayload(owner: string, id: string, messageId: string) {
  const database = db(),
    payload = readEnginePayload(owner, id);
  if (!payload) throw new EngineError("Encrypted payload unavailable.", 404);
  const job = database.prepare("SELECT message_id FROM engine_job WHERE payload_id=?").get(id);
  if (job && job.message_id !== messageId)
    throw new EngineError("This payload already belongs to an execution.", 409);
  database
    .prepare("INSERT OR IGNORE INTO engine_message_binding(payload_id,message_id) VALUES(?,?)")
    .run(id, messageId);
  const bound = database.prepare("SELECT message_id FROM engine_message_binding WHERE payload_id=?").get(id);
  if (bound?.message_id !== messageId)
    throw new EngineError("This payload belongs to a different Gateway request.", 409);
}

export function releaseEngineResult(owner: string, id: string, messageId: string, outputDigest: string) {
  const database = db(),
    digestHex = outputDigest.replace(/^0x/, "");
  const released = database
    .prepare(
      `UPDATE engine_message_binding SET released_digest=? WHERE payload_id=? AND message_id=?
    AND EXISTS(SELECT 1 FROM engine_payload p JOIN engine_job j ON p.id=j.payload_id WHERE p.id=? AND p.owner=?
    AND j.message_id=? AND j.status='completed' AND j.output_digest=?)`,
    )
    .run(digestHex, id, messageId, id, owner.toLowerCase(), messageId, digestHex);
  if (!released.changes) throw new EngineError("The registered result does not match this request.", 409);
}

export function inputBytes(owner: string, id: string) {
  const row = db()
    .prepare("SELECT a,b FROM engine_payload WHERE owner=? AND id=?")
    .get(owner.toLowerCase(), id);
  if (!row) throw new EngineError("Encrypted payload unavailable for this wallet.", 404);
  return [row.a, row.b] as [Uint8Array, Uint8Array];
}

const jobQuery = `SELECT j.id, j.payload_id AS payloadId, p.key_id AS keyId, p.operation, p.a_ref, p.b_ref, j.status,
  j.output_digest, j.duration_ms AS durationMs, j.message_id AS messageId, j.at FROM engine_job j JOIN engine_payload p ON j.payload_id=p.id`;

function execution(row: Record<string, unknown>): EngineExecution {
  const hash = row.output_digest as string | null;
  return {
    id: String(row.id),
    payloadId: String(row.payloadId),
    keyId: String(row.keyId),
    operation: row.operation as EngineOperation,
    inputRefs: [String(row.a_ref), String(row.b_ref)],
    status: row.status as EngineExecution["status"],
    at: String(row.at),
    messageId: row.messageId as string | null,
    durationMs: row.durationMs as number | null,
    outputRef: hash ? reference(hash) : null,
    outputDigest: hash ? `0x${hash}` : null,
  };
}

export function readEngineExecution(owner: string, id: string): EngineExecution {
  const row = db().prepare(jobQuery + " WHERE j.id=? AND p.owner=?").get(id, owner.toLowerCase());
  if (!row) throw new EngineError("This execution is unavailable for the current wallet.", 404);
  return execution(row);
}

// Synchronous SQLite transaction spans the bounded arithmetic call. A crash rolls back the job,
// and another worker waits for the same payload's transaction before checking its identity.
export function evaluateOnce(
  owner: string,
  id: string,
  messageId: string | null,
  compute: (operation: EngineOperation) => Uint8Array,
) {
  const database = db();
  const wallet = owner.toLowerCase();
  database.exec("BEGIN IMMEDIATE");
  try {
    const payload = readEnginePayload(wallet, id);
    if (!payload) throw new EngineError("Encrypted payload unavailable for this wallet.", 404);
    const binding = database
      .prepare("SELECT message_id FROM engine_message_binding WHERE payload_id=?")
      .get(id);
    if ((binding?.message_id ?? null) !== messageId)
      throw new EngineError("Payload is already bound to another request or execution.", 409);
    const existing = database.prepare(jobQuery + " WHERE p.owner=? AND p.id=?").get(wallet, id);
    if (existing) {
      if (existing.messageId !== messageId)
        throw new EngineError("Payload is already bound to another execution.", 409);
      database.exec("COMMIT");
      return execution(existing);
    }
    const job = randomUUID(),
      start = performance.now();
    let output: Uint8Array | null = null;
    try {
      output = compute(payload.operation);
    } catch {
      /* Persist the failed attempt without recording native errors or inputs. */
    }
    const at = new Date().toISOString();
    database
      .prepare(
        `INSERT INTO engine_job(id,payload_id,message_id,status,output,output_digest,duration_ms,at) VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        job,
        id,
        messageId,
        output ? "completed" : "failed",
        output,
        output ? digest(output) : null,
        Math.round((performance.now() - start) * 100) / 100,
        at,
      );
    const saved = database.prepare(jobQuery + " WHERE j.id=?").get(job)!;
    database.exec("COMMIT");
    return execution(saved);
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function encryptedResult(owner: string, job: string) {
  const row = db()
    .prepare(
      `SELECT j.output,p.key_id FROM engine_job j JOIN engine_payload p ON j.payload_id=p.id LEFT JOIN engine_message_binding b ON p.id=b.payload_id
    WHERE p.owner=? AND j.id=? AND j.status='completed' AND (b.message_id IS NULL OR b.released_digest=j.output_digest)`,
    )
    .get(owner.toLowerCase(), job);
  if (!row) throw new EngineError("Encrypted result unavailable for this wallet.", 404);
  db()
    .prepare(
      `INSERT INTO engine_disclosure VALUES(?,?) ON CONFLICT(execution_id) DO UPDATE SET at=excluded.at`,
    )
    .run(job, new Date().toISOString());
  return { keyId: String(row.key_id), ciphertext: Buffer.from(row.output as Uint8Array).toString("base64") };
}

export function engineHistory(ownerAddress: string): EngineHistory {
  const owner = ownerAddress.toLowerCase(),
    database = db();
  const executions = database
    .prepare(jobQuery + " WHERE p.owner=? ORDER BY j.at DESC LIMIT 100")
    .all(owner)
    .map(execution);
  const gatewayTable = database.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='gateway_messages'").get();
  // Gateway is optional. Its message record is authoritative for both existing and new bindings.
  const receiver = gatewayTable
    ? `(SELECT json_extract(g.record, '$.receiver') FROM gateway_messages g
        WHERE g.id=b.message_id AND g.payload=c.payload_id AND g.owner=c.owner)`
    : "NULL";
  const rows = database
    .prepare(
      `WITH c AS (
        SELECT id AS payload_id, owner, a_ref AS ref, key_id, 'Input A' AS kind, length(a) AS bytes, at
          FROM engine_payload WHERE owner=?
        UNION ALL SELECT id, owner, b_ref, key_id, 'Input B', length(b), at FROM engine_payload WHERE owner=?
        UNION ALL SELECT p.id, p.owner, 'sha256:' || j.output_digest, p.key_id, 'Result', length(j.output), j.at
          FROM engine_job j JOIN engine_payload p ON j.payload_id=p.id WHERE p.owner=? AND j.status='completed'
        ORDER BY at DESC LIMIT 300
      )
      SELECT c.*, b.message_id, ${receiver} AS receiver FROM c
        LEFT JOIN engine_message_binding b ON b.payload_id=c.payload_id ORDER BY c.at DESC`,
    )
    .all(owner, owner, owner);
  return {
    executions,
    ciphertexts: rows.map((row) => ({
      ref: String(row.ref),
      keyId: String(row.key_id),
      kind: row.kind as EngineHistory["ciphertexts"][number]["kind"],
      bytes: Number(row.bytes),
      at: String(row.at),
      owner,
      messageId: row.message_id as string | null,
      receiver: row.receiver as string | null,
      contextId: engineContextId,
    })),
  };
}

export function listDisclosureRequests(owner: string) {
  return db()
    .prepare(
      `SELECT d.execution_id,j.message_id,p.owner,d.at FROM engine_disclosure d
    JOIN engine_job j ON j.id=d.execution_id JOIN engine_payload p ON p.id=j.payload_id
    WHERE p.owner=? ORDER BY d.at DESC LIMIT 100`,
    )
    .all(owner.toLowerCase())
    .map((row) => ({
      id: "disclosure-" + row.execution_id,
      executionId: String(row.execution_id),
      messageId: row.message_id as string | null,
      recipient: String(row.owner),
      status: "Authorized" as const,
      at: String(row.at),
    }));
}

export function getEngineOverview(owner: string) {
  const database = db(),
    wallet = owner.toLowerCase();
  const counts = database
    .prepare(
      "SELECT count(*) AS n FROM engine_job j JOIN engine_payload p ON j.payload_id=p.id WHERE p.owner=?",
    )
    .get(wallet)!;
  const latest = database
    .prepare(jobQuery + " WHERE p.owner=? ORDER BY j.at DESC LIMIT 12")
    .all(wallet)
    .map(execution);
  return {
    executions: Number(counts.n),
    pending: 0,
    activity: [
      ...latest.map((row) => ({
        id: row.id,
        title: `Encrypted ${row.operation}`,
        status: row.status,
        at: row.at,
        href: `/dashboard/engine?execution=${row.id}`,
      })),
      ...listDisclosureRequests(wallet)
        .slice(0, 12)
        .map((row) => ({
          id: row.id,
          title: "Result disclosure request",
          status: row.status,
          at: row.at,
          href: `/dashboard/engine?execution=${row.executionId}`,
        })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 12),
  };
}
