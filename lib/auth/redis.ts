import { createHash } from "node:crypto";
import { WalletAuthError, type WalletChallenge as RedisWalletChallenge, type WalletSession } from "./session";
export type { RedisWalletChallenge };

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const unavailable = () => new WalletAuthError(503, "Wallet session storage is unavailable. Try again shortly.");

function endpoint(value: string) {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new WalletAuthError(503, "The wallet session storage URL is invalid."); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash) {
    throw new WalletAuthError(503, "The wallet session storage URL is invalid.");
  }
  return url.toString();
}

export function redisWalletConfig(env: NodeJS.ProcessEnv = process.env) {
  const upstash = { url: env.UPSTASH_REDIS_REST_URL?.trim(), token: env.UPSTASH_REDIS_REST_TOKEN?.trim() };
  const marketplace = { url: env.KV_REST_API_URL?.trim(), token: env.KV_REST_API_TOKEN?.trim() };
  if (!!upstash.url !== !!upstash.token || !!marketplace.url !== !!marketplace.token) {
    throw new WalletAuthError(503, "Wallet session storage requires a matching REST URL and token.");
  }
  const pair = upstash.url ? upstash : marketplace;
  if (!pair.url || !pair.token) return null;
  const environment = env.VERCEL_TARGET_ENV || env.VERCEL_ENV || env.NODE_ENV || "development";
  const project = env.VERCEL_PROJECT_ID || env.VERCEL_PROJECT_PRODUCTION_URL || env.ZENO_APP_ORIGIN || env.VERCEL_URL || "zeno";
  const branch = env.VERCEL_ENV === "preview" ? env.VERCEL_GIT_COMMIT_REF || env.VERCEL_URL : "";
  const namespace = env.ZENO_AUTH_NAMESPACE?.trim() ||
    JSON.stringify([project, environment, branch, env.ZENO_ASSET_NETWORK || "local"]);
  return { url: endpoint(pair.url), token: pair.token, namespace };
}

// Upstash sends ordinary EVAL to the primary. A replica read immediately after
// verification or logout could otherwise return a missing or revoked session.
const read = "return redis.call('GET', KEYS[1])";
const rateLimit = `
  local deadline = redis.call('HGET', KEYS[1], 'until')
  if not deadline or tonumber(deadline) <= tonumber(ARGV[1]) then
    redis.call('HSET', KEYS[1], 'hits', 1, 'until', tonumber(ARGV[1]) + 60000)
    redis.call('PEXPIRE', KEYS[1], 60000)
    return 1
  end
  return redis.call('HINCRBY', KEYS[1], 'hits', 1)
`;
const save = `
  if not redis.call('SET', KEYS[1], ARGV[1], 'PXAT', ARGV[2], 'NX') then return 0 end
  if KEYS[2] and KEYS[1] ~= KEYS[2] then redis.call('DEL', KEYS[2]) end
  return 1
`;
const consume = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  if not redis.call('SET', KEYS[2], ARGV[2], 'PXAT', ARGV[3], 'NX') then return -1 end
  redis.call('DEL', KEYS[1])
  if KEYS[3] and KEYS[3] ~= KEYS[2] then redis.call('DEL', KEYS[3]) end
  return 1
`;

function encodeChallenge(record: RedisWalletChallenge) {
  const { address, chainId, origin, message, expiresAt } = record;
  return JSON.stringify({ address, chainId, origin, message, expiresAt });
}

function decode(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") throw unavailable();
  try {
    const record = JSON.parse(value);
    if (record && typeof record === "object" && !Array.isArray(record)) return record;
  } catch { /* Treat an invalid record as a storage error. */ }
  throw unavailable();
}

function decodeSession(record: Record<string, unknown>): WalletSession {
  const { address, chainId, expiresAt } = record;
  if (typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address) ||
      typeof chainId !== "number" || !Number.isSafeInteger(chainId) || chainId <= 0 ||
      typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt)) throw unavailable();
  return { address: address as WalletSession["address"], chainId, expiresAt };
}

export class RedisWalletStorage {
  private readonly url: string;
  private readonly token: string;
  private readonly prefix: string;

  constructor(url: string, token: string, namespace: string) {
    this.url = endpoint(url);
    if (!token.trim() || /\s/.test(token) || !namespace.trim()) {
      throw new WalletAuthError(503, "Wallet session storage configuration is invalid.");
    }
    this.token = token;
    // Co-locate this namespace's keys so challenge consumption and session rotation are atomic.
    this.prefix = `zeno:wallet:v1:{${hash(namespace)}}:`;
  }

  private async command(args: (string | number)[]): Promise<unknown> {
    try {
      const response = await fetch(this.url, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      if (response.ok) {
        const reply: unknown = await response.json();
        if (reply && typeof reply === "object" && !("error" in reply) && "result" in reply) return reply.result;
      }
    } catch { /* A provider error can contain the REST URL or command payload. */ }
    throw unavailable();
  }

  async limit(bucket: string, limit: number, now: number) {
    const hits = await this.command(["EVAL", rateLimit, 1, this.prefix + "rate:" + hash(bucket), now]);
    if (typeof hits !== "number" || !Number.isSafeInteger(hits) || hits < 1) throw unavailable();
    if (hits > limit) throw new WalletAuthError(429, "Too many requests. Try again in a minute.");
  }

  async saveChallenge(hash: string, record: RedisWalletChallenge, previousHash: string | undefined, now: number) {
    const keys = [this.prefix + "challenge:" + hash];
    if (previousHash) keys.push(this.prefix + "challenge:" + previousHash);
    if (record.expiresAt <= now ||
        await this.command(["EVAL", save, keys.length, ...keys, encodeChallenge(record), record.expiresAt]) !== 1) throw unavailable();
  }

  async challenge(hash: string): Promise<RedisWalletChallenge | null> {
    const result = await this.command(["EVAL", read, 1, this.prefix + "challenge:" + hash]);
    if (result === null) return null;
    const record = decode(result);
    if (typeof record.origin !== "string" || typeof record.message !== "string") throw unavailable();
    return { ...decodeSession(record), origin: record.origin, message: record.message };
  }

  async consume(hash: string, expectedChallenge: RedisWalletChallenge, sessionHash: string, session: WalletSession,
    previousSessionHash: string | undefined, now: number) {
    if (expectedChallenge.expiresAt <= now || session.expiresAt <= now) return false;
    const keys = [this.prefix + "challenge:" + hash, this.prefix + "session:" + sessionHash];
    if (previousSessionHash) keys.push(this.prefix + "session:" + previousSessionHash);
    const result = await this.command([
      "EVAL", consume, keys.length, ...keys, encodeChallenge(expectedChallenge), JSON.stringify(session), session.expiresAt,
    ]);
    if (result !== 0 && result !== 1) throw unavailable();
    return result === 1;
  }

  async session(hash: string): Promise<WalletSession | null> {
    const result = await this.command(["EVAL", read, 1, this.prefix + "session:" + hash]);
    return result === null ? null : decodeSession(decode(result));
  }

  async revoke(sessionHash?: string, challengeHash?: string) {
    const keys: string[] = [];
    if (sessionHash) keys.push(this.prefix + "session:" + sessionHash);
    if (challengeHash) keys.push(this.prefix + "challenge:" + challengeHash);
    if (!keys.length) return;
    const count = await this.command(["DEL", ...keys]);
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > keys.length) throw unavailable();
  }
}
