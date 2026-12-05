import { randomUUID } from "node:crypto";
import { redisCommand } from "../protocol/redis-rest";
import { digest, EngineError, enginePayloadIdentity, type getEngineOverview } from "./store";
import { engineContextId, type EncryptedPair, type EngineExecution, type EngineHistory, type EngineOperation } from "./types";

const hour = 60 * 60 * 1000;
const retention = 24 * hour;
const perWalletPerHour = 60;
const maxActive = 160;

type Config = { url: string; token: string; namespace: string };
type Job = { id: string; at: string; durationMs: number; digest: string | null; bytes: number };
type RecordMeta = {
  id: string;
  keyId: string;
  operation: EngineOperation;
  at: string;
  refs: [string, string];
  sizes: [number, number];
  job?: Job;
  disclosed?: string;
};
type Inputs = { execution: EngineExecution } | {
  operation: EngineOperation; commitment: string; left: Uint8Array; right: Uint8Array;
};
const unavailable = () => new EngineError("Engine storage is unavailable. Try again shortly.", 503);
const noPayload = () => new EngineError("Encrypted payload unavailable for this wallet.", 404);
const noJob = () => new EngineError("This execution is unavailable for the current wallet.", 404);

// Keep ciphertext outside the wallet's history hash. Even a full history read
// transfers only small records. All keys in one script share a Redis hash slot.
const save = `
  local prior = redis.call('HMGET', KEYS[1], 'owner', 'commitment')
  if prior[1] then
    if prior[1] == ARGV[1] and prior[2] == ARGV[2] then return 1 end
    return -1
  end
  redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[5])
  local expired = redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', ARGV[5])
  for _, id in ipairs(expired) do redis.call('HDEL', KEYS[4], id) end
  redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', ARGV[5])
  if redis.call('ZCOUNT', KEYS[3], '(' .. ARGV[6], '+inf') >= tonumber(ARGV[7]) then return -2 end
  if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[8]) then return -3 end
  redis.call('HSET', KEYS[1], 'owner', ARGV[1], 'commitment', ARGV[2], 'until', ARGV[4], 'a', ARGV[10], 'b', ARGV[11])
  redis.call('ZADD', KEYS[2], ARGV[3], ARGV[9])
  redis.call('ZADD', KEYS[3], ARGV[3], ARGV[9])
  redis.call('HSET', KEYS[4], ARGV[9], ARGV[12])
  redis.call('PEXPIREAT', KEYS[1], ARGV[4])
  for i = 2, #KEYS do
    redis.call('PEXPIREAT', KEYS[i], ARGV[4], 'NX')
    redis.call('PEXPIREAT', KEYS[i], ARGV[4], 'GT')
  end
  return 1
`;

const inputs = `
  local p = redis.call('HMGET', KEYS[1], 'owner', 'commitment', 'job')
  if p[1] ~= ARGV[1] then return 0 end
  local meta = redis.call('HGET', KEYS[2], ARGV[2])
  if not meta then return 0 end
  if p[3] then return {meta} end
  local bytes = redis.call('HMGET', KEYS[1], 'a', 'b')
  return {meta, p[2], bytes[1], bytes[2]}
`;

const finish = `
  local p = redis.call('HMGET', KEYS[1], 'owner', 'commitment', 'until', 'job')
  if p[1] ~= ARGV[1] or p[2] ~= ARGV[3] then return 0 end
  local raw = redis.call('HGET', KEYS[2], ARGV[2])
  if not raw then return 0 end
  if p[4] then return raw end
  if redis.call('EXISTS', KEYS[3]) ~= 0 then return -1 end
  local record = cjson.decode(raw)
  record.job = cjson.decode(ARGV[4])
  raw = cjson.encode(record)
  redis.call('HSET', KEYS[3], 'owner', ARGV[1], 'meta', raw, 'output', ARGV[5])
  redis.call('PEXPIREAT', KEYS[3], p[3])
  redis.call('HSET', KEYS[1], 'job', record.job.id)
  redis.call('HSET', KEYS[2], ARGV[2], raw)
  return raw
`;

const execution = `
  if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
  return redis.call('HGET', KEYS[1], 'meta')
`;

const result = `
  if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
  local fields = redis.call('HMGET', KEYS[1], 'meta', 'output')
  if not fields[2] or fields[2] == '' then return 0 end
  local record = cjson.decode(fields[1])
  record.disclosed = ARGV[2]
  redis.call('HSET', KEYS[2], record.id, cjson.encode(record))
  return fields
`;

const metadata = `
  local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. ARGV[1], '+inf')
  if #ids == 0 then return {} end
  local rows = redis.call('HMGET', KEYS[2], unpack(ids))
  if ARGV[2] == 'history' then return rows end
  local jobs = {}
  for _, raw in ipairs(rows) do
    local r = cjson.decode(raw)
    if r.job then
      table.insert(jobs, {r.job.id, r.operation, r.job.at, r.job.digest == cjson.null and 'failed' or 'completed', r.disclosed or ''})
    end
  end
  return jobs
`;

function parseMeta(value: unknown): RecordMeta {
  try {
    if (typeof value === "string") {
      const row = JSON.parse(value);
      if (row && typeof row.id === "string" && typeof row.keyId === "string" && Array.isArray(row.refs) &&
          row.refs.length === 2 && Array.isArray(row.sizes) && row.sizes.length === 2) return row;
    }
  } catch { /* The provider response is private. */ }
  throw unavailable();
}

function describe(row: RecordMeta): EngineExecution {
  const job = row.job;
  if (!job) throw unavailable();
  return {
    id: job.id, payloadId: row.id, operation: row.operation, keyId: row.keyId, inputRefs: row.refs,
    status: job.digest ? "completed" : "failed", at: job.at, durationMs: job.durationMs, messageId: null,
    outputRef: job.digest ? `sha256:${job.digest}` : null, outputDigest: job.digest ? `0x${job.digest}` : null,
  };
}

function ciphertext(value: unknown, size: number, ref: string): Buffer {
  if (typeof value !== "string") throw unavailable();
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== size || "sha256:" + digest(bytes) !== ref) throw unavailable();
  return bytes;
}

export class RedisEngineStore {
  private readonly prefix: string;
  private readonly config: Config;
  constructor(config: Config) {
    this.config = config;
    this.prefix = `zeno:engine:v1:{${digest(config.namespace)}}:`;
  }

  private index(owner: string) { return this.prefix + "wallet:" + owner.toLowerCase(); }
  private async run(script: string, keys: string[], args: (string | number)[]) {
    try { return await redisCommand(this.config.url, this.config.token, ["EVAL", script, keys.length, ...keys, ...args]); }
    catch { throw unavailable(); }
  }

  async save(address: string, pair: EncryptedPair, a: Uint8Array, b: Uint8Array) {
    const owner = address.toLowerCase(), index = this.index(owner), now = Date.now();
    const { ha, hb, commitment } = enginePayloadIdentity(owner, pair, a, b);
    const row: RecordMeta = {
      id: pair.payloadId, keyId: pair.keyId, operation: pair.operation, at: new Date(now).toISOString(),
      refs: ["sha256:" + ha, "sha256:" + hb], sizes: [a.byteLength, b.byteLength],
    };
    const reply = await this.run(save, [this.prefix + "payload:" + row.id, this.prefix + "active", index, index + ":meta"],
      [owner, commitment, now, now + retention, now - retention, now - hour, perWalletPerHour, maxActive,
        row.id, Buffer.from(a).toString("base64"), Buffer.from(b).toString("base64"), JSON.stringify(row)]);
    if (reply === -1) throw new EngineError("Payload ID is unavailable.", 409);
    if (reply === -2) throw new EngineError("Wallet payload quota reached. Try again later.", 429);
    if (reply === -3) throw new EngineError("Hosted Engine capacity reached. Try again after older payloads expire.", 429);
    if (reply !== 1) throw unavailable();
    return { payloadId: row.id, commitment };
  }

  async inputs(owner: string, id: string): Promise<Inputs> {
    const reply = await this.run(inputs, [this.prefix + "payload:" + id, this.index(owner) + ":meta"], [owner.toLowerCase(), id]);
    if (reply === 0) throw noPayload();
    if (!Array.isArray(reply)) throw unavailable();
    const row = parseMeta(reply[0]);
    if (row.job) return { execution: describe(row) };
    const [, commitment, a, b] = reply;
    if (typeof commitment !== "string") throw unavailable();
    return { operation: row.operation, commitment, left: ciphertext(a, row.sizes[0], row.refs[0]), right: ciphertext(b, row.sizes[1], row.refs[1]) };
  }

  async finish(owner: string, id: string, commitment: string, output: Uint8Array | null, durationMs: number) {
    const job: Job = {
      id: randomUUID(), at: new Date().toISOString(), durationMs: Math.round(durationMs * 100) / 100,
      digest: output ? digest(output) : null, bytes: output?.byteLength ?? 0,
    };
    const reply = await this.run(finish, [this.prefix + "payload:" + id, this.index(owner) + ":meta", this.prefix + "job:" + job.id],
      [owner.toLowerCase(), id, commitment, JSON.stringify(job), output ? Buffer.from(output).toString("base64") : ""]);
    if (reply === 0) throw noPayload();
    return describe(parseMeta(reply));
  }

  async execution(owner: string, job: string) {
    const reply = await this.run(execution, [this.prefix + "job:" + job], [owner.toLowerCase()]);
    if (reply === 0) throw noJob();
    return describe(parseMeta(reply));
  }

  async result(owner: string, job: string) {
    const reply = await this.run(result, [this.prefix + "job:" + job, this.index(owner) + ":meta"],
      [owner.toLowerCase(), new Date().toISOString()]);
    if (reply === 0) throw new EngineError("Encrypted result unavailable for this wallet.", 404);
    if (!Array.isArray(reply) || typeof reply[1] !== "string") throw unavailable();
    const row = parseMeta(reply[0]);
    if (!row.job?.digest) throw unavailable();
    ciphertext(reply[1], row.job.bytes, "sha256:" + row.job.digest);
    return { keyId: row.keyId, ciphertext: reply[1] };
  }

  async history(address: string): Promise<EngineHistory> {
    const owner = address.toLowerCase(), index = this.index(owner);
    const rows = await this.run(metadata, [index, index + ":meta"], [Date.now() - retention, "history"]);
    if (!Array.isArray(rows)) throw unavailable();
    const executions: EngineExecution[] = [], ciphertexts: EngineHistory["ciphertexts"] = [];
    for (const raw of rows) {
      const row = parseMeta(raw);
      const common = { owner, keyId: row.keyId, contextId: engineContextId, messageId: null, receiver: null };
      ciphertexts.push(
        { ...common, kind: "Input A", ref: row.refs[0], at: row.at, bytes: row.sizes[0] },
        { ...common, kind: "Input B", ref: row.refs[1], at: row.at, bytes: row.sizes[1] },
      );
      if (row.job) {
        const job = describe(row);
        executions.push(job);
        if (job.outputRef) ciphertexts.push({ ...common, kind: "Result", ref: job.outputRef, bytes: row.job.bytes, at: job.at });
      }
    }
    const newest = (a: {at: string}, b: {at: string}) => b.at.localeCompare(a.at);
    return { executions: executions.sort(newest).slice(0, 100), ciphertexts: ciphertexts.sort(newest).slice(0, 300) };
  }

  async summary(owner: string): Promise<ReturnType<typeof getEngineOverview>> {
    const index = this.index(owner);
    const jobs = await this.run(metadata, [index, index + ":meta"], [Date.now() - retention, "summary"]);
    if (!Array.isArray(jobs)) throw unavailable();
    const activity: ReturnType<typeof getEngineOverview>["activity"] = [];
    for (const row of jobs) {
      if (!Array.isArray(row) || row.length !== 5) throw unavailable();
      const [id, operation, at, status, disclosed] = row;
      const href = `/dashboard/engine?execution=${id}`;
      activity.push({ id, title: `Encrypted ${operation}`, at, status, href });
      if (disclosed) activity.push({ id: "disclosure-" + id, title: "Result disclosure request", at: disclosed, status: "Authorized", href });
    }
    return { executions: jobs.length, pending: 0, activity: activity.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12) };
  }
}
