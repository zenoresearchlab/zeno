import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import { createSiweMessage } from "viem/siwe";

export type WalletSession = { address: Address; chainId: number; expiresAt: number };
export type WalletChallenge = WalletSession & { origin: string; message: string };
type MaybeAsync<T> = T | Promise<T>;
export interface WalletStorage {
  limit(bucket: string, limit: number, now: number): MaybeAsync<void>;
  saveChallenge(hash: string, record: WalletChallenge, previousHash: string | undefined, now: number): MaybeAsync<void>;
  challenge(hash: string): MaybeAsync<WalletChallenge | null>;
  consume(hash: string, challenge: WalletChallenge, sessionHash: string, session: WalletSession, previousHash: string | undefined, now: number): MaybeAsync<boolean>;
  session(hash: string): MaybeAsync<WalletSession | null>;
  revoke(sessionHash?: string, challengeHash?: string): MaybeAsync<void>;
}
export const CHALLENGE_SECONDS = 300;
export const SESSION_SECONDS = 8 * 60 * 60;

export class WalletAuthError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const initialized = new WeakSet<DatabaseSync>();

export function prepareWalletStore(db: DatabaseSync) {
  if (initialized.has(db)) return db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS wallet_challenges (
      token_hash TEXT PRIMARY KEY, address TEXT NOT NULL, chain_id INTEGER NOT NULL,
      origin TEXT NOT NULL, message TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_sessions (
      token_hash TEXT PRIMARY KEY, address TEXT NOT NULL, chain_id INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS wallet_challenge_expiry ON wallet_challenges(expires_at);
    CREATE INDEX IF NOT EXISTS wallet_session_expiry ON wallet_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS wallet_rate_limits (
      bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  initialized.add(db);
  return db;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export const walletTokenHash = (token?: string) => token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : undefined;
const newToken = () => randomBytes(32).toString("hex");

export function limitAttempts(db: DatabaseSync, bucket: string, limit: number, now = Date.now()) {
  db.prepare("DELETE FROM wallet_rate_limits WHERE expires_at <= ?").run(now);
  const entry = db.prepare(`
    INSERT INTO wallet_rate_limits(bucket,hits,expires_at) VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1
    RETURNING hits
  `).get(digest(bucket), now + 60_000);
  if (Number(entry?.hits) > limit) throw new WalletAuthError(429, "Too many requests. Try again in a minute.");
}

function createChallenge(address: unknown, chainId: unknown, origin: string, allowed: number[], now: number) {
  if (typeof address !== "string" || !isAddress(address)) throw new WalletAuthError(400, "Choose a valid EVM account.");
  if (typeof chainId !== "number" || !allowed.includes(chainId)) throw new WalletAuthError(400, "Select a supported network.");
  const account = getAddress(address);
  const token = newToken();
  const expiresAt = now + CHALLENGE_SECONDS * 1000;
  const message = createSiweMessage({
    address: account, chainId, domain: new URL(origin).host, uri: new URL("/dashboard", origin).href,
    statement: "Sign in to the ZENO developer workspace.", version: "1",
    nonce: randomBytes(16).toString("hex"), issuedAt: new Date(now), expirationTime: new Date(expiresAt),
  });
  return { token, record: { address: account, chainId, origin, message, expiresAt } };
}

export function sqliteWalletStorage(database: () => DatabaseSync) {
  return {
    limit(bucket: string, limit: number, now: number) { limitAttempts(database(), bucket, limit, now); },
    saveChallenge(hash: string, record: WalletChallenge, previousHash: string | undefined, now: number) {
      const db = database();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM wallet_challenges WHERE expires_at <= ? OR token_hash = ?").run(now, previousHash ?? null);
        db.prepare("DELETE FROM wallet_sessions WHERE expires_at <= ?").run(now);
        db.prepare("INSERT INTO wallet_challenges VALUES (?,?,?,?,?,?)").run(hash, record.address, record.chainId, record.origin, record.message, record.expiresAt);
        db.exec("COMMIT");
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    challenge(hash: string) {
      return database().prepare("SELECT address,chain_id AS chainId,origin,message,expires_at AS expiresAt FROM wallet_challenges WHERE token_hash=?").get(hash) as WalletChallenge | undefined ?? null;
    },
    consume(hash: string, _challenge: WalletChallenge, sessionHash: string, session: WalletSession, previousHash: string | undefined, now: number) {
      const db = database();
      db.exec("BEGIN IMMEDIATE");
      try {
        const consumed = db.prepare("DELETE FROM wallet_challenges WHERE token_hash=? AND expires_at>?").run(hash, now);
        if (consumed.changes === 1) {
          if (previousHash) db.prepare("DELETE FROM wallet_sessions WHERE token_hash=?").run(previousHash);
          db.prepare("INSERT INTO wallet_sessions VALUES (?,?,?,?)").run(sessionHash, session.address, session.chainId, session.expiresAt);
        }
        db.exec("COMMIT");
        return consumed.changes === 1;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    session(hash: string) {
      return database().prepare("SELECT address,chain_id AS chainId,expires_at AS expiresAt FROM wallet_sessions WHERE token_hash=?").get(hash) as WalletSession | undefined ?? null;
    },
    revoke(sessionHash?: string, challengeHash?: string) {
      const db = database();
      if (sessionHash) db.prepare("DELETE FROM wallet_sessions WHERE token_hash=?").run(sessionHash);
      if (challengeHash) db.prepare("DELETE FROM wallet_challenges WHERE token_hash=?").run(challengeHash);
    },
  } satisfies WalletStorage;
}

// The standalone SQLite tools also issue challenges synchronously.
export function issueChallenge(db: DatabaseSync, address: unknown, chainId: unknown, origin: string, allowed: number[], previous?: string, now = Date.now()) {
  const { token, record } = createChallenge(address, chainId, origin, allowed, now);
  const storage = sqliteWalletStorage(() => db);
  storage.limit("wallet:challenge", 240, now);
  storage.limit("wallet:challenge:" + record.address, 12, now);
  storage.saveChallenge(digest(token), record, walletTokenHash(previous), now);
  return { token, message: record.message };
}

export async function issueStoredChallenge(storage: WalletStorage, address: unknown, chainId: unknown, origin: string, allowed: number[], previous?: string, now = Date.now()) {
  const { token, record } = createChallenge(address, chainId, origin, allowed, now);
  await storage.limit("wallet:challenge", 240, now);
  await storage.limit("wallet:challenge:" + record.address, 12, now);
  await storage.saveChallenge(digest(token), record, walletTokenHash(previous), now);
  return { token, message: record.message };
}

export async function authenticateStoredChallenge(storage: WalletStorage, token: string | undefined, signature: unknown, origin: string, allowed: number[], previousSession?: string, clock = Date.now) {
  await storage.limit("wallet:verify", 360, clock());
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new WalletAuthError(401, "Request a new sign-in message.");
  await storage.limit("wallet:verify:" + digest(token), 6, clock());
  if (typeof signature !== "string" || !/^0x[\da-f]{130}$/i.test(signature)) throw new WalletAuthError(400, "The wallet returned an invalid signature.");
  const hash = digest(token);
  const challenge = await storage.challenge(hash);
  if (!challenge || challenge.expiresAt <= clock() || challenge.origin !== origin || !allowed.includes(challenge.chainId)) throw new WalletAuthError(401, "Sign-in message expired or already used. Connect again.");
  const { address, chainId, message } = challenge;
  const valid = await verifyMessage({ address, message, signature: signature as Hex }).catch(() => false);
  if (!valid) throw new WalletAuthError(401, "The signature does not match the requested account.");
  const now = clock();
  const session = { address, chainId, expiresAt: now + SESSION_SECONDS * 1000 };
  const sessionToken = newToken();
  if (!await storage.consume(hash, challenge, digest(sessionToken), session, walletTokenHash(previousSession), now)) throw new WalletAuthError(401, "Sign-in message expired or already used. Connect again.");
  return { session, token: sessionToken };
}

export function authenticate(db: DatabaseSync, token: string | undefined, signature: unknown, origin: string, allowed: number[], previousSession?: string, clock = Date.now) {
  return authenticateStoredChallenge(sqliteWalletStorage(() => db), token, signature, origin, allowed, previousSession, clock);
}

export function readWalletSession(db: DatabaseSync, token?: string, now = Date.now()): WalletSession | null {
  const hash = walletTokenHash(token);
  const row = hash ? sqliteWalletStorage(() => db).session(hash) : null;
  return row && row.expiresAt > now ? { ...row } : null;
}

export function revokeSession(db: DatabaseSync, sessionToken?: string, challengeToken?: string) {
  sqliteWalletStorage(() => db).revoke(walletTokenHash(sessionToken), walletTokenHash(challengeToken));
}

export function checkedOrigin(request: Request, configured?: string) {
  const origin = new URL(configured || request.url).origin;
  if (request.headers.get("origin") !== origin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new WalletAuthError(403, "Use the ZENO workspace on its configured origin.");
  }
  const url = new URL(origin);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new WalletAuthError(403, "Wallet authentication requires HTTPS or localhost.");
  }
  return origin;
}
