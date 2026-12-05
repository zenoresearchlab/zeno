import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { zeroHash } from "viem";
import { assetCipherRef } from "../lib/assets/asset-envelope.ts";
import { hostedAssetLedger, RedisAssetLedger } from "../lib/assets/redis-ledger.ts";
import { redisCommand } from "../lib/protocol/redis-rest.ts";

const loopback = process.env.ZENO_TEST_REDIS_REST_LOOPBACK;
if (loopback) assert.equal(new URL(loopback).hostname, "127.0.0.1");
const alice = "0x00000000000000000000000000000000000000aa";
const bob = "0x00000000000000000000000000000000000000bb";
const carol = "0x00000000000000000000000000000000000000cc";
const hex = () => "0x" + randomBytes(32).toString("hex");
const config = () => ({ url: loopback ?? "https://asset.example.invalid", token: "disposable-wallet-test", namespace: randomUUID() });
function wire(kind, scope) {
  // The policy is exercised by the hosted E2E. This fixture preserves wire size,
  // authenticated-record shape and immutable commitment identity on the storage side.
  return JSON.stringify({ version: 1, key: "test", kind, scope, cipher: "A".repeat(174916), mac: randomBytes(32).toString("hex") });
}
function draft(deployment, kind = "send", owner = alice, recipient = bob) {
  const binding = hex(), body = wire("amount", binding), time = new Date().toISOString();
  return { body, row: { id: hex(), deployment, chain: 46630, kind, owner,
    recipient: kind === "send" ? recipient : owner, nonce: hex(), binding, amount_ref: assetCipherRef(body),
    public_units: kind === "send" ? "0" : "100", input_tag: hex(), status: "awaiting wallet",
    source_tx: null, submitted_tx: null, settlement_tx: null, destination_tx: null, error: null, created_at: time, updated_at: time } };
}

test("hosted asset ledger suppresses upstream messages and rejects ciphertext substitution", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "private provider error" }, { status: 500 }));
  const ledger = new RedisAssetLedger(config());
  await assert.rejects(ledger.sampleCipher(), { message: "The hosted Testnet asset ledger is unavailable." });
  const { row } = draft(hex());
  await assert.rejects(ledger.insertPrepared(row, wire("amount", row.binding)), /Invalid Testnet asset draft/);
});

test("the native Vercel Testnet ledger accepts only wallet-approved settlement", t => {
  const env = { VERCEL_ENV: "production", ZENO_ASSET_NETWORK: "robinhood-testnet", ZENO_ASSET_OPERATOR_MODE: "file" };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
    process.env[name] = value;
  }
  assert.throws(hostedAssetLedger, /wallet operator mode/);
  delete process.env.ZENO_ASSET_OPERATOR_MODE;
  assert.throws(hostedAssetLedger, /wallet operator mode/);
  process.env.ZENO_ASSET_NETWORK = "robinhood-mainnet";
  assert.equal(hostedAssetLedger(), null);
});

test("asset operations are idempotent, private and recoverable across independent workers", { skip: !loopback }, async () => {
  const c = config(), a = new RedisAssetLedger(c), b = new RedisAssetLedger(c), deployment = hex();
  const { row, body } = draft(deployment);
  assert.equal(await a.sampleCipher(), null);
  const variant = wire("amount", row.binding);
  const rival = { ...row, id: hex(), amount_ref: assetCipherRef(variant) };
  const [first, second] = await Promise.all([a.insertPrepared(row, body), b.insertPrepared(rival, variant)]);
  assert.deepEqual(first, second);
  assert.deepEqual(await a.byNonce(deployment, 46630, alice, row.nonce), first);
  await assert.rejects(a.insertPrepared({ ...rival, input_tag: hex() }, variant), /nonce/);
  assert.equal(await a.sampleCipher(), first.id === row.id ? body : variant);
  assert.equal(await b.readCipher(first.amount_ref), await a.sampleCipher());
  assert.equal((await a.history(deployment, alice)).length, 1);
  assert.deepEqual(await b.history(deployment, bob), []);
  assert.deepEqual(await a.operatorQueue(deployment, alice), []);
  await a.update(first.id, { status: "pending", source_tx: hex() }, { status: "awaiting wallet" });
  assert.equal((await b.history(deployment, bob))[0].id, first.id);
  assert.equal((await a.operatorQueue(deployment, carol))[0].id, first.id);
  const current = await b.byId(first.id);
  assert.equal(await a.canReadAmount(current, alice), true);
  assert.equal(await a.canReadAmount(current, bob), false);
  const candidate = wire("balance", "46630:" + alice), alt = wire("balance", "46630:" + alice);
  const [canonical, duplicate] = await Promise.all([
    a.recordCipher(assetCipherRef(candidate), candidate, first.id, alice, zeroHash),
    b.recordCipher(assetCipherRef(alt), alt, first.id, alice, zeroHash),
  ]);
  assert.equal(duplicate, canonical);
  assert.equal(assetCipherRef(await b.readCipher(canonical)), canonical);
  await a.update(first.id, { status: "completed", settlement_tx: hex() }, { status: ["failed", "pending"] });
  await b.update(first.id, { status: "pending", error: "stale RPC" });
  assert.equal((await a.byId(first.id)).status, "completed");
  assert.deepEqual(await a.operatorQueue(deployment, alice), []);
  assert.deepEqual(await b.pending(deployment, 8), []);
  assert.equal(await b.canReadAmount(current, bob), true);
  const grant = { event: "grant", reader: carol, expiresAt: Date.now() + 60000 };
  await a.recordTransferAccess(current, alice, 46630, grant);
  assert.equal(await b.canReadAmount(current, carol), true);
  await b.recordTransferAccess(current, carol, 46630, { event: "amount_read" });
  const prefix = a.kmsLedgerGuardKey.slice(0, -"rows".length);
  await redisCommand(c.url, c.token, ["EVAL", "return redis.call('SET',KEYS[1],20000)", 1, prefix + "audit-budget"]);
  await assert.rejects(a.recordTransferAccess(current, carol, 46630, { event: "amount_read" }), /audit is full/);
  await a.recordTransferAccess(current, alice, 46630, { event: "revoke", reader: carol });
  await assert.rejects(b.recordTransferAccess(current, carol, 46630, { event: "amount_read" }), /current transfer amount grant/);
  assert.equal(await b.canReadAmount(current, carol), false);
  assert.equal(await new RedisAssetLedger(config()).sampleCipher(), null);
});

test("admissions preserve settlement and full exit capacity, with fair scan and cancellation recovery", { skip: !loopback }, async () => {
  const c = config(), ledger = new RedisAssetLedger(c), deployment = hex();
  const prefix = ledger.kmsLedgerGuardKey.slice(0, -"rows".length);
  const all = Array.from({ length: 5 }, () => draft(deployment, "shield"));
  const outcomes = await Promise.allSettled(all.map(({ row, body }) => ledger.insertPrepared(row, body)));
  const accepted = outcomes.filter(x => x.status === "fulfilled");
  assert.equal(accepted.length, 4);
  assert.match(outcomes.find(x => x.status === "rejected").reason.message, /outstanding/);
  const scan1 = await ledger.pending(deployment, 2), scan2 = await ledger.pending(deployment, 2);
  assert.equal(new Set([...scan1,...scan2].map(x => x.id)).size, 4);
  // Fill the remaining ordinary allocation in this disposable namespace.
  await redisCommand(c.url, c.token, ["EVAL", "return redis.call('HSET',KEYS[1],'allocated',384)", 1, prefix + "budget"]);
  const extra = draft(deployment, "shield", carol);
  await assert.rejects(ledger.insertPrepared(extra.row, extra.body), /storage limit/);
  const shield = accepted[0].value;
  const prepared = wire("balance", "46630:" + alice);
  await ledger.recordCipher(assetCipherRef(prepared), prepared, shield.id, alice, zeroHash);
  const exit = draft(deployment, "unshield");
  await ledger.insertPrepared(exit.row, exit.body, true);
  const next = draft(deployment, "unshield");
  await assert.rejects(ledger.insertPrepared(next.row, next.body, true), /existing full Unshield/);
  await ledger.update(exit.row.id, { status: "cancelled", settlement_tx: hex() });
  await ledger.insertPrepared(next.row, next.body, true);
  for (const ref of [shield.amount_ref, exit.row.amount_ref, next.row.amount_ref, assetCipherRef(prepared)]) {
    assert.equal(assetCipherRef(await ledger.readCipher(ref)), ref);
  }
});
