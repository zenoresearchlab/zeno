import { createHash } from "node:crypto";
import type { Address, Hex } from "viem";
import { redisWalletConfig } from "../auth/redis";
import { isHostedOnVercel } from "../protocol/paths";
import { redisCommand } from "../protocol/redis-rest";
import { assetCipherRef, readAssetBody } from "./asset-envelope";
import { selectedPublicAssetChain } from "./network-mode";
import { publicOperation, type AssetCheckpoint, type AssetRow, type CheckpointGuard } from "./store";
import type { AssetChain } from "./types";

type Config = NonNullable<ReturnType<typeof redisWalletConfig>>;
type Access = { event: "amount_read" } | { event: "grant"; reader: Address; expiresAt: number } | { event: "revoke"; reader: Address };

// The lifetime reservation counts all durable preimages, including ones that have
// been quoted but never broadcast. Keep room for session storage and the Engine.
const slots = 384;
const retrySlots = 64;
const maxDrafts = 4;
const maxAudit = 20000;
const unavailable = () => new Error("The hosted Testnet asset ledger is unavailable.");
const capacity = () => new Error("The Testnet trial has reached its storage limit. Funded wallets can request a full Unshield.");
const terminal = ["completed", "cancelled"];

const insert = `
  local op = cjson.decode(ARGV[1])
  local prior = redis.call('HGET', KEYS[2], ARGV[2])
  if prior then return redis.call('HGET', KEYS[1], prior) end
  if redis.call('HEXISTS', KEYS[1], op.id) == 1 then return -1 end
  local full = ARGV[5] == '1' and op.kind == 'unshield'
  local credits = tonumber(redis.call('HGET', KEYS[7], ARGV[6]) or '0')
  local reservedExit = full and credits > 0
  if not reservedExit and redis.call('SCARD', KEYS[8]) >= tonumber(ARGV[9]) then return -2 end
  -- A live sponsored exit is always resumable from the owner history.
  if reservedExit and redis.call('HEXISTS', KEYS[11], ARGV[6]) == 1 then return -3 end
  local transitions = op.kind == 'send' and 2 or 1
  local cost = 1 + transitions
  if op.kind ~= 'unshield' then cost = cost + 2 end
  if reservedExit then cost = 0 end
  if tonumber(redis.call('HGET', KEYS[9], 'allocated') or '0') + cost > tonumber(ARGV[8]) then return -4 end
  redis.call('HINCRBY', KEYS[9], 'allocated', cost)
  if reservedExit then
    redis.call('HINCRBY', KEYS[7], ARGV[6], -1)
    redis.call('HSET', KEYS[11], ARGV[6], op.id)
    redis.call('HSET', KEYS[12], op.id, 1)
  else redis.call('SADD', KEYS[8], op.id) end
  if op.kind ~= 'unshield' then redis.call('HINCRBY', KEYS[7], ARGV[7], 1) end
  redis.call('HSET', KEYS[1], op.id, ARGV[1])
  redis.call('HSET', KEYS[2], ARGV[2], op.id)
  redis.call('HSET', KEYS[3], op.amount_ref, ARGV[3])
  redis.call('SET', KEYS[4], op.amount_ref, 'NX')
  redis.call('ZADD', KEYS[5], ARGV[4], op.id)
  redis.call('ZADD', KEYS[6], redis.call('INCR', KEYS[10]), op.id)
  return ARGV[1]
`;

const transition = `
  local stored = redis.call('HGET', KEYS[2], ARGV[2])
  if stored then return stored end
  local raw = redis.call('HGET', KEYS[1], ARGV[1])
  if not raw then return -1 end
  local op = cjson.decode(raw)
  if op.status == 'completed' or op.status == 'cancelled' then return -1 end
  if op.owner ~= ARGV[3] and (op.kind ~= 'send' or op.recipient ~= ARGV[3]) then return -1 end
  -- Each participant's first quote is reserved at admission. Later variants
  -- keep the old preimage so a wallet can still broadcast an earlier quote.
  if redis.call('SISMEMBER', KEYS[3], ARGV[3]) == 1 then
    if tonumber(redis.call('HGET', KEYS[5], 'retries') or '0') >= tonumber(ARGV[6]) then return -2 end
    redis.call('HINCRBY', KEYS[5], 'retries', 1)
  end
  redis.call('SADD', KEYS[3], ARGV[3])
  redis.call('HSET', KEYS[4], ARGV[4], ARGV[5])
  redis.call('HSET', KEYS[2], ARGV[2], ARGV[4])
  return ARGV[4]
`;

const update = `
  local raw = redis.call('HGET', KEYS[1], ARGV[1])
  if not raw then return 0 end
  local row, changes, guard = cjson.decode(raw), cjson.decode(ARGV[2]), cjson.decode(ARGV[3])
  for field, expected in pairs(guard) do
    if type(expected) == 'table' then
      local match = false
      for _, value in ipairs(expected) do if row[field] == value then match = true end end
      if not match then return 0 end
    elseif row[field] ~= expected then return 0 end
  end
  local wasTerminal = row.status == 'completed' or row.status == 'cancelled'
  -- An older RPC observation cannot reopen a finalized operation.
  if wasTerminal then return 0 end
  for key, value in pairs(changes) do row[key] = value end
  redis.call('HSET', KEYS[1], row.id, cjson.encode(row))
  if row.source_tx ~= cjson.null then redis.call('ZADD', KEYS[2], ARGV[4], row.id) end
  if row.source_tx ~= cjson.null and row.status == 'pending' then
    redis.call('ZADD', KEYS[3], ARGV[4], row.id)
  else redis.call('ZREM', KEYS[3], row.id) end
  if row.status == 'completed' or row.status == 'cancelled' then
    redis.call('ZREM', KEYS[4], row.id)
    redis.call('SREM', KEYS[5], row.id)
    if redis.call('HDEL', KEYS[7], row.id) == 1 then
      redis.call('HDEL', KEYS[6], ARGV[5])
      -- A cancelled full exit might already have an outstanding signed quote.
      -- Keep its immutable records and replace its two reserved slots within
      -- the bounded retry budget. Replaying this finalization cannot spend twice.
      if row.status == 'cancelled' and tonumber(redis.call('HGET', KEYS[9], 'retries') or '0') + 2 <= tonumber(ARGV[6]) then
        redis.call('HINCRBY', KEYS[9], 'retries', 2)
        redis.call('HINCRBY', KEYS[8], ARGV[5], 1)
      end
    end
  end
  return 1
`;

const rowsFromIndex = `
  local ids
  if ARGV[2] == 'history' then ids = redis.call('ZREVRANGE', KEYS[2], 0, tonumber(ARGV[1])-1)
  else ids = redis.call('ZRANGE', KEYS[2], 0, tonumber(ARGV[1])-1) end
  if #ids == 0 then return {} end
  if ARGV[2] == 'rotate' then
    for _, id in ipairs(ids) do redis.call('ZADD', KEYS[2], redis.call('INCR', KEYS[3]), id) end
  end
  return redis.call('HMGET', KEYS[1], unpack(ids))
`;

const authorize = `
  local raw = redis.call('HGET', KEYS[1], ARGV[1])
  if not raw then return 0 end
  local row = cjson.decode(raw)
  if row.kind ~= 'send' then return 0 end
  if row.owner == ARGV[2] then return 1 end
  if row.status ~= 'completed' then return 0 end
  if row.recipient == ARGV[2] then return 1 end
  return tonumber(redis.call('HGET', KEYS[2], ARGV[2]) or 0) > tonumber(ARGV[3]) and 1 or 0
`;

const disclosure = `
  local entry = cjson.decode(ARGV[1])
  local change = 1
  local prior
  if entry.event ~= 'balance_read' then
    local raw = redis.call('HGET', KEYS[1], entry.operationId)
    if not raw then return -1 end
    local row = cjson.decode(raw)
    if row.kind ~= 'send' or row.owner ~= entry.subject or row.amount_ref ~= entry.commitment then return -1 end
    prior = redis.call('HGET', KEYS[2], entry.reader)
    if entry.event == 'amount_read' then
      if entry.actor ~= row.owner then
        if row.status ~= 'completed' then return -1 end
        if entry.actor ~= row.recipient then
          if not prior or tonumber(prior) <= entry.recordedAt then return -1 end
          entry.expiresAt = tonumber(prior)
        end
      end
    else
      if entry.actor ~= row.owner or row.status ~= 'completed' then return -1 end
      if entry.event == 'revoke' then
        if not prior then return 0 end
        entry.expiresAt = tonumber(prior)
        change = 0
      elseif not prior then change = 2 end
    end
  end
  -- Every new grant reserves one audit slot for revocation.
  if tonumber(redis.call('GET', KEYS[4]) or 0) + change > tonumber(ARGV[2]) then return -2 end
  if entry.event == 'grant' then redis.call('HSET', KEYS[2], entry.reader, entry.expiresAt) end
  if entry.event == 'revoke' then redis.call('HDEL', KEYS[2], entry.reader) end
  redis.call('INCRBY', KEYS[4], change)
  redis.call('RPUSH', KEYS[3], cjson.encode(entry))
  return 1
`;

function parseRow(value: unknown): AssetRow {
  if (typeof value !== "string") throw unavailable();
  const row = JSON.parse(value) as AssetRow;
  if (row?.chain !== 46630 || !row.id || !row.owner || !row.deployment) throw unavailable();
  return row;
}

export class RedisAssetLedger {
  private readonly prefix: string;
  readonly kmsKey: string;
  readonly kmsLedgerGuardKey: string;
  constructor(private readonly config: Config) {
    this.prefix = `zeno:assets:46630:v1:{${createHash("sha256").update(config.namespace).digest("hex")}}:`;
    this.kmsKey = this.prefix + "key-capsule";
    this.kmsLedgerGuardKey = this.prefix + "rows";
  }

  private async run(script: string, keys: string[], args: (string | number)[] = []) {
    try {
      return await redisCommand(this.config.url, this.config.token,
        ["EVAL", script, keys.length, ...keys.map(key => this.prefix + key), ...args]);
    } catch { throw unavailable(); }
  }
  private wallet(d: Hex, a: Address) { return d + ":" + a.toLowerCase(); }
  private shard(ref: Hex) { return "ciphers:" + ref.slice(2, 3); }

  async byId(id: Hex) {
    const raw = await this.run("return redis.call('HGET', KEYS[1], ARGV[1])", ["rows"], [id]);
    return raw == null ? undefined : parseRow(raw);
  }
  async byNonce(deployment: Hex, chain: number, owner: Address, nonce: Hex) {
    if (chain !== 46630) return;
    const raw = await this.run(`
      local id = redis.call('HGET',KEYS[1],ARGV[1])
      if id then return redis.call('HGET',KEYS[2],id) end
      return false`, ["nonces", "rows"], [this.wallet(deployment, owner) + ":" + nonce]);
    return raw == null ? undefined : parseRow(raw);
  }
  async insertPrepared(row: AssetRow, body: string, fullExit = false) {
    const amount = readAssetBody(body);
    if (row.chain !== 46630 || row.kind === "bridge" || row.status !== "awaiting wallet" ||
        row.source_tx || row.submitted_tx || amount.kind !== "amount" || amount.scope !== row.binding ||
        assetCipherRef(body) !== row.amount_ref) throw new Error("Invalid Testnet asset draft.");
    const owner = this.wallet(row.deployment, row.owner);
    const credited = this.wallet(row.deployment, row.kind === "send" ? row.recipient : row.owner);
    const value = await this.run(insert, ["rows", "nonces", this.shard(row.amount_ref), "first-ref",
      "history:" + owner, "pending:" + row.deployment, "exit-tickets", "drafts:" + owner,
      "budget", "sequence", "active-exits", "reserved-exits"],
      [JSON.stringify(row), owner + ":" + row.nonce, body, Date.parse(row.created_at), fullExit ? 1 : 0,
        owner, credited, slots, maxDrafts]);
    if (value === -1) throw new Error("Asset request ID already exists.");
    if (value === -2) throw new Error("Complete or cancel an outstanding wallet request before preparing another.");
    if (value === -3) throw new Error("Resume the existing full Unshield in Activity.");
    if (value === -4) throw capacity();
    const saved = parseRow(value);
    if (saved.input_tag !== row.input_tag || saved.binding !== row.binding)
      throw new Error("This wallet nonce already belongs to a different request.");
    return saved;
  }
  async recordCipher(ref: Hex, body: string, operationId: Hex, owner: Address, previousRef: Hex): Promise<Hex> {
    const balance = readAssetBody(body), account = owner.toLowerCase();
    if (balance.kind !== "balance" || balance.scope !== "46630:" + account || assetCipherRef(body) !== ref)
      throw new Error("Invalid Testnet balance record.");
    const result = await this.run(transition, ["rows", "quotes:" + operationId, "prepared-for:" + operationId,
      this.shard(ref), "budget"], [operationId, account + ":" + previousRef, account, ref, body, retrySlots]);
    if (result === -2) throw new Error("The Testnet trial has reached its settlement retry limit.");
    if (typeof result !== "string" || !/^0x[0-9a-f]{64}$/.test(result)) throw unavailable();
    return result as Hex;
  }
  async readCipher(ref: Hex): Promise<string> {
    const result = await this.run("return redis.call('HGET', KEYS[1], ARGV[1])", [this.shard(ref)], [ref]);
    if (typeof result !== "string" || assetCipherRef(result) !== ref)
      throw new Error("Encrypted record unavailable. Restore the matching asset ledger.");
    return result;
  }
  async sampleCipher(): Promise<string | null> {
    const ref = await this.run(`
      local ref = redis.call('GET', KEYS[1])
      if ref then return ref end
      if redis.call('HLEN', KEYS[2]) > 0 then return -1 end
      for i = 3, #KEYS do if redis.call('EXISTS', KEYS[i]) == 1 then return -1 end end
      return false`, ["first-ref", "rows", ..."0123456789abcdef".split("").map(n => "ciphers:" + n)]);
    if (ref == null) return null;
    if (typeof ref !== "string" || !/^0x[0-9a-f]{64}$/.test(ref)) throw unavailable();
    return this.readCipher(ref as Hex);
  }

  async update(id: Hex, values: AssetCheckpoint, guard: CheckpointGuard = {}) {
    const row = await this.byId(id);
    if (!row || terminal.includes(row.status)) return;
    const owner = this.wallet(row.deployment, row.owner);
    await this.run(update, ["rows", "history:" + this.wallet(row.deployment, row.recipient),
      "queue:" + row.deployment, "pending:" + row.deployment, "drafts:" + owner, "active-exits",
      "reserved-exits", "exit-tickets", "budget"],
      [id, JSON.stringify(values), JSON.stringify(guard), Date.parse(row.created_at), owner, retrySlots]);
  }

  private async indexed(index: string, mode: "history" | "queue" | "rotate", limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid asset history limit.");
    const result = await this.run(rowsFromIndex, ["rows", index, "sequence"], [limit, mode]);
    if (!Array.isArray(result)) throw unavailable();
    return result.map(parseRow);
  }
  async history(deployment: Hex, wallet: Address) {
    return (await this.indexed("history:" + this.wallet(deployment, wallet), "history", 100))
      .map(row => publicOperation(row, wallet));
  }
  async operatorQueue(deployment: Hex, viewer: Address) {
    return (await this.indexed("queue:" + deployment, "queue", 100)).map(row => publicOperation(row, viewer));
  }
  pending(deployment: Hex, limit: number) {
    return this.indexed("pending:" + deployment, "rotate", limit);
  }

  async canReadAmount(row: AssetRow, reader: Address) {
    return await this.run(authorize, ["rows", "grants:" + row.id], [row.id, reader.toLowerCase(), Date.now()]) === 1;
  }
  private async audit(entry: object, id: string) {
    const result = await this.run(disclosure, ["rows", "grants:" + id, "audit", "audit-budget"],
      [JSON.stringify(entry), maxAudit]);
    if (result === -1) throw new Error("A current transfer amount grant is required.");
    if (result === -2) throw new Error("The hosted disclosure audit is full. New disclosures are paused.");
    if (result !== 0 && result !== 1) throw unavailable();
  }
  auditBalanceRead(deployment: Hex, chain: AssetChain, wallet: Address, commitment: Hex) {
    return this.audit({ recordedAt: Date.now(), event: "balance_read", deployment, chain, actorChain: chain,
      actor: wallet, subject: wallet, reader: wallet, operationId: null, commitment, expiresAt: null }, "");
  }
  recordTransferAccess(row: AssetRow, actor: Address, actorChain: number, access: Access) {
    const account = actor.toLowerCase();
    return this.audit({ event: access.event, recordedAt: Date.now(), deployment: row.deployment,
      chain: row.chain, actorChain, actor: account, subject: row.owner,
      reader: access.event === "amount_read" ? account : access.reader.toLowerCase(),
      operationId: row.id, commitment: row.amount_ref, expiresAt: access.event === "grant" ? access.expiresAt : null }, row.id);
  }
}

export function hostedAssetLedger(): RedisAssetLedger | null {
  if (!isHostedOnVercel() || selectedPublicAssetChain() !== 46630) return null;
  if (process.env.ZENO_ASSET_OPERATOR_MODE !== "wallet")
    throw new Error("Hosted Testnet settlement requires wallet operator mode.");
  const config = redisWalletConfig();
  if (!config) throw unavailable();
  return new RedisAssetLedger(config);
}
