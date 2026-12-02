import assert from "node:assert/strict";
import { test } from "node:test";
import { probeSessionWallet, sessionSigner } from "../lib/auth/wallet-binding.ts";
import { DatabaseSync } from "node:sqlite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  authenticate, checkedOrigin, CHALLENGE_SECONDS, issueChallenge, limitAttempts,
  prepareWalletStore, readWalletSession, revokeSession, SESSION_SECONDS,
} from "../lib/auth/session.ts";

const origin = "https://example.test";
const chain = 46630;
const allowed = [chain];
function fixture(t) {
  const db = prepareWalletStore(new DatabaseSync(":memory:"));
  t.after(() => db.close());
  const account = privateKeyToAccount(generatePrivateKey());
  const issue = () => issueChallenge(db, account.address, chain, origin, allowed);
  return { db, account, issue };
}

test("a wallet signature creates a revocable, expiring, opaque server session", async t => {
  const { db, account, issue } = fixture(t);
  const challenge = issue();
  assert.match(challenge.message, /example.test wants you to sign in/);
  assert.match(challenge.message, /Chain ID: 46630/);
  assert.match(challenge.message, /Nonce: [0-9a-f]{32}/);
  assert.equal(readWalletSession(db), null);
  assert.equal(readWalletSession(db, challenge.token), null);
  const signature = await account.signMessage({ message: challenge.message });
  const result = await authenticate(db, challenge.token, signature, origin, allowed);
  assert.equal(result.session.address, account.address);
  assert.equal(result.session.chainId, chain);
  assert.deepEqual(readWalletSession(db, result.token), result.session);
  assert.notEqual(db.prepare("SELECT token_hash FROM wallet_sessions").get().token_hash, result.token);
  assert.equal(readWalletSession(db, result.token, Date.now() + SESSION_SECONDS * 1000 + 1), null);
  revokeSession(db, result.token);
  assert.equal(readWalletSession(db, result.token), null);
});

test("concurrent requests consume a signed challenge exactly once", async t => {
  const { db, account, issue } = fixture(t);
  const { message, token } = issue();
  const signature = await account.signMessage({ message });
  const verify = () => authenticate(db, token, signature, origin, allowed);
  const results = await Promise.allSettled([verify(), verify()]);
  assert.deepEqual(results.map(r => r.status).sort(), ["fulfilled", "rejected"]);
  await assert.rejects(verify(), { status: 401 });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM wallet_sessions").get().n, 1);
});

test("verification is bound to the originating browser challenge, origin, account and network", async t => {
  const { db, account, issue } = fixture(t);
  const { message, token } = issue();
  const signature = await account.signMessage({ message });
  const other = privateKeyToAccount(generatePrivateKey());
  await assert.rejects(authenticate(db, token, await other.signMessage({ message }), origin, allowed), { status: 401 });
  await assert.rejects(authenticate(db, issue().token, signature, origin, allowed), { status: 401 });
  await assert.rejects(authenticate(db, token, signature, "https://elsewhere.test", allowed), { status: 401 });
  await assert.rejects(authenticate(db, token, signature, origin, []), { status: 401 });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM wallet_sessions").get().n, 0);
});

test("expired challenges and replaced account sessions cannot be used", async t => {
  const { db, account, issue } = fixture(t);
  const old = issue();
  const oldSig = await account.signMessage({ message: old.message });
  await assert.rejects(authenticate(db, old.token, oldSig, origin, allowed, undefined, () => Date.now() + CHALLENGE_SECONDS * 1000 + 1), { status: 401 });
  const a = issue();
  const previous = await authenticate(db, a.token, await account.signMessage({ message: a.message }), origin, allowed);
  const b = issue();
  const current = await authenticate(db, b.token, await account.signMessage({ message: b.message }), origin, allowed, previous.token);
  assert.equal(readWalletSession(db, previous.token), null);
  assert.deepEqual(readWalletSession(db, current.token), current.session);
  const pending = issue();
  revokeSession(db, current.token, pending.token);
  await assert.rejects(authenticate(db, pending.token, await account.signMessage({ message: pending.message }), origin, allowed), { status: 401 });
});

test("invalid wallet/network and excessive challenge requests are refused", t => {
  const { db, account } = fixture(t);
  assert.throws(() => issueChallenge(db, "unrelated", chain, origin, allowed), { status: 400 });
  assert.throws(() => issueChallenge(db, account.address, 123, origin, allowed), { status: 400 });
  limitAttempts(db, "test", 1, 1000);
  assert.throws(() => limitAttempts(db, "test", 1, 1001), { status: 429 });
  assert.doesNotThrow(() => limitAttempts(db, "test", 1, 62000));
});

test("writes require the configured same origin and a secure connection or loopback", () => {
  const make = (url, headers) => new Request(url, { method: "POST", headers });
  assert.equal(checkedOrigin(make(origin, { origin })), origin);
  assert.equal(checkedOrigin(make("http://localhost:3000", { origin: "http://localhost:3000" })), "http://localhost:3000");
  assert.equal(checkedOrigin(make("http://internal", { origin }), origin), origin);
  assert.throws(() => checkedOrigin(make(origin, {})), { status: 403 });
  assert.throws(() => checkedOrigin(make(origin, { origin: "https://elsewhere.test" })), { status: 403 });
  assert.throws(() => checkedOrigin(make(origin, { origin, "sec-fetch-site": "cross-site" })), { status: 403 });
  assert.throws(() => checkedOrigin(make("http://example.test", { origin: "http://example.test" })), { status: 403 });
});

test("an unavailable wallet can restore the signed session without a new challenge", async () => {
  const session = { address: "0x00000000000000000000000000000000000000ab", chainId: chain, expiresAt: Date.now() + 60000 };
  let accounts = [];
  let network = "0xb626";
  let offline = true;
  let submissions = 0;
  let changes = 0;
  const provider = { request: async ({ method }) => {
    if (offline) throw new Error("Provider is starting");
    if (method === "eth_accounts") return accounts;
    if (method === "eth_chainId") return network;
    if (method === "eth_sendTransaction") return ++submissions;
    throw new Error("Unexpected request");
  } };
  const signer = sessionSigner(provider, session, () => true, () => { changes++; });
  const send = () => signer.request({ method: "eth_sendTransaction" });
  assert.equal(await probeSessionWallet(provider, session), "unavailable");
  offline = false;
  await assert.rejects(send(), /reconnect/i);
  assert.equal(changes, 0);
  assert.equal(submissions, 0);
  accounts = [session.address];
  assert.equal(await send(), 1);
  network = "0x1";
  await assert.rejects(send(), /changed/);
  assert.equal(changes, 1);
  network = "0xb626";
  accounts = ["0x00000000000000000000000000000000000000cd"];
  await assert.rejects(send(), /changed/);
  assert.equal(changes, 2);
  assert.equal(submissions, 1);
});

test("a signing action captured before the connector changes is never forwarded", async () => {
  const session = { address: "0x00000000000000000000000000000000000000ab", chainId: chain, expiresAt: Date.now() + 60000 };
  let active = true;
  const calls = [];
  const provider = { request: async ({ method }) => {
    calls.push(method);
    if (method === "eth_accounts") return [session.address];
    if (method === "eth_chainId") { active = false; return "0xb626"; }
    throw new Error("Unexpected signing request");
  } };
  const signer = sessionSigner(provider, session, () => active, () => assert.fail("The replacement connector owns its session"));
  await assert.rejects(signer.request({ method: "eth_sendTransaction" }), /session changed/);
  assert.deepEqual(calls, ["eth_accounts", "eth_chainId"]);
  const expired = sessionSigner(provider, { ...session, expiresAt: Date.now() - 1 }, () => true, () => {});
  await assert.rejects(expired.request({ method: "eth_sendTransaction" }), /Reconnect/);
  assert.equal(calls.length, 2);
});
