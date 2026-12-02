import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getAddress, isAddress, verifyMessage, type Address, type Hex } from "viem";
import { createSiweMessage } from "viem/siwe";

export type WalletSession = { address: Address; chainId: number; expiresAt: number };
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

export function issueChallenge(db: DatabaseSync, address: unknown, chainId: unknown, origin: string, allowed: number[], previous?: string, now = Date.now()) {
  if (typeof address !== "string" || !isAddress(address)) throw new WalletAuthError(400, "Choose a valid EVM account.");
  if (typeof chainId !== "number" || !allowed.includes(chainId)) throw new WalletAuthError(400, "Select a supported network.");
  const account = getAddress(address);
  limitAttempts(db, "wallet:challenge", 240, now);
  limitAttempts(db, "wallet:challenge:" + account, 12, now);
  const token = newToken();
  const expiresAt = now + CHALLENGE_SECONDS * 1000;
  const message = createSiweMessage({
    address: account, chainId, domain: new URL(origin).host, uri: new URL("/dashboard", origin).href,
    statement: "Sign in to the ZENO developer workspace.", version: "1",
    nonce: randomBytes(16).toString("hex"), issuedAt: new Date(now), expirationTime: new Date(expiresAt),
  });
  db.prepare("DELETE FROM wallet_challenges WHERE expires_at <= ? OR token_hash = ?").run(now, digest(previous ?? ""));
  db.prepare("DELETE FROM wallet_sessions WHERE expires_at <= ?").run(now);
  db.prepare("INSERT INTO wallet_challenges VALUES (?,?,?,?,?,?)").run(digest(token), account, chainId, origin, message, expiresAt);
  return { token, message };
}

export async function authenticate(db: DatabaseSync, token: string | undefined, signature: unknown, origin: string, allowed: number[], previousSession?: string, clock = Date.now) {
  limitAttempts(db, "wallet:verify", 360, clock());
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new WalletAuthError(401, "Request a new sign-in message.");
  limitAttempts(db, "wallet:verify:" + digest(token), 6, clock());
  if (typeof signature !== "string" || !/^0x[\da-f]{130}$/i.test(signature)) throw new WalletAuthError(400, "The wallet returned an invalid signature.");
  const hash = digest(token);
  const challenge = db.prepare("SELECT * FROM wallet_challenges WHERE token_hash = ? AND expires_at > ? AND origin = ?").get(hash, clock(), origin);
  if (!challenge || !allowed.includes(Number(challenge.chain_id))) throw new WalletAuthError(401, "Sign-in message expired or already used. Connect again.");
  const address = challenge.address as Address;
  const valid = await verifyMessage({ address, message: String(challenge.message), signature: signature as Hex }).catch(() => false);
  if (!valid) throw new WalletAuthError(401, "The signature does not match the requested account.");
  const now = clock();
  const session = { address, chainId: Number(challenge.chain_id), expiresAt: now + SESSION_SECONDS * 1000 };
  const sessionToken = newToken();
  db.exec("BEGIN IMMEDIATE");
  try {
    const consumed = db.prepare("DELETE FROM wallet_challenges WHERE token_hash = ? AND expires_at > ?").run(hash, now);
    if (consumed.changes !== 1) throw new WalletAuthError(401, "Sign-in message expired or already used. Connect again.");
    if (previousSession) revokeSession(db, previousSession);
    db.prepare("INSERT INTO wallet_sessions VALUES (?,?,?,?)").run(digest(sessionToken), address, session.chainId, session.expiresAt);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { session, token: sessionToken };
}

export function readWalletSession(db: DatabaseSync, token?: string, now = Date.now()): WalletSession | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = db.prepare("SELECT address,chain_id,expires_at FROM wallet_sessions WHERE token_hash = ? AND expires_at > ?").get(digest(token), now);
  return row ? { address: row.address as Address, chainId: Number(row.chain_id), expiresAt: Number(row.expires_at) } : null;
}

export function revokeSession(db: DatabaseSync, sessionToken?: string, challengeToken?: string) {
  if (sessionToken) db.prepare("DELETE FROM wallet_sessions WHERE token_hash = ?").run(digest(sessionToken));
  if (challengeToken) db.prepare("DELETE FROM wallet_challenges WHERE token_hash = ?").run(digest(challengeToken));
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
