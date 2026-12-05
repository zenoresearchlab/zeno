import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { RedisEngineStore } from "../lib/engine/redis-store.ts";
import { engineContextId } from "../lib/engine/types.ts";

const loopback = process.env.ZENO_TEST_REDIS_REST_LOOPBACK;
if (loopback) assert.equal(new URL(loopback).hostname, "127.0.0.1");
const token = "disposable-wallet-test";
const alice = "0x00000000000000000000000000000000000000aa";
const bob = "0x00000000000000000000000000000000000000bb";
const a = Buffer.from([17, 9, 3]), b = Buffer.from([25, 40, 9]);
const output = Uint8Array.from([3, 2, 1, 0]);
function pair(owner) {
  return { recipient: owner, payloadId: randomUUID(), keyId: randomUUID(), contextId: engineContextId, operation: "add",
    inputs: [a.toString("base64"), b.toString("base64")] };
}
const config = () => ({ url: loopback ?? "https://engine.example.invalid/", token, namespace: randomUUID() });

test("hosted Engine rejects transport failures without disclosing the provider reply or payload", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(init.headers.Authorization, "Bearer " + token);
    return Response.json({ error: "private upstream detail" }, { status: 500 });
  });
  const store = new RedisEngineStore(config());
  await assert.rejects(store.save(alice, pair(alice), a, b), err => err.status === 503 && !/private upstream detail/.test(err.message));
  assert.equal(fetch.mock.callCount(), 1);
});

// These exercise the actual atomic Lua commands against a disposable local Redis REST bridge.
// The hosted HTTP and cryptographic integration use the same ZENO_TEST_REDIS_REST_LOOPBACK fixture.
test("shared Redis Engine preserves wallet isolation, idempotency, history and disclosure", { skip: !loopback }, async () => {
  const c = config(), first = new RedisEngineStore(c), second = new RedisEngineStore(c);
  const other = new RedisEngineStore(config());
  const p = pair(alice);
  const saved = await first.save(alice, p, a, b);
  assert.deepEqual(await second.save(alice.toUpperCase(), p, a, b), saved);
  await assert.rejects(second.save(alice, p, b, a), { status: 409 });
  await assert.rejects(second.save(bob, p, a, b), { status: 409 });
  await assert.rejects(second.inputs(bob, p.payloadId), { status: 404 });
  await assert.rejects(other.inputs(alice, p.payloadId), { status: 404 });
  const pending = await second.inputs(alice, p.payloadId);
  assert.deepEqual(pending.left, a);
  assert.deepEqual(pending.right, b);
  assert.equal(pending.commitment, saved.commitment);
  await assert.rejects(first.finish(alice, p.payloadId, "wrong-commitment", output, 12), { status: 404 });
  const [job, duplicate] = await Promise.all([
    first.finish(alice, p.payloadId, pending.commitment, output, 12),
    second.finish(alice, p.payloadId, pending.commitment, output, 13),
  ]);
  assert.deepEqual(duplicate, job);
  assert.equal(job.messageId, null);
  assert.equal(job.status, "completed");
  assert.deepEqual(await second.inputs(alice, p.payloadId), { execution: job });
  assert.deepEqual(await second.execution(alice, job.id), job);
  await assert.rejects(second.execution(bob, job.id), { status: 404 });
  await assert.rejects(second.result(bob, job.id), { status: 404 });
  assert.deepEqual(await second.result(alice, job.id), { keyId: p.keyId, ciphertext: Buffer.from(output).toString("base64") });
  await second.result(alice, job.id);
  const history = await first.history(alice);
  assert.deepEqual(history.executions, [job]);
  assert.deepEqual(history.ciphertexts.map(x => x.kind).sort(), ["Input A", "Input B", "Result"]);
  assert.ok(history.ciphertexts.every(x => x.owner === alice && x.receiver === null && x.messageId === null));
  assert.deepEqual(await other.history(alice), { executions: [], ciphertexts: [] });
  const summary = await first.summary(alice);
  assert.equal(summary.executions, 1);
  assert.deepEqual(summary.activity.map(x => x.title).sort(), ["Encrypted add", "Result disclosure request"]);
  const failed = pair(alice);
  const { commitment } = await second.save(alice, failed, a, b);
  const fail = await first.finish(alice, failed.payloadId, commitment, null, 1);
  assert.equal(fail.status, "failed");
  assert.deepEqual(await second.finish(alice, failed.payloadId, commitment, output, 3), fail);
  await assert.rejects(second.result(alice, fail.id), { status: 404 });
});

test("rolling wallet and global quotas survive retries and worker changes", { skip: !loopback }, async () => {
  const c = config(), first = new RedisEngineStore(c), second = new RedisEngineStore(c);
  const p = pair(alice);
  const initial = await first.save(alice, p, a, b);
  async function registerMany(owner, n) {
    for (let i = 0; i < n; i += 8) {
      await Promise.all(Array.from({ length: Math.min(8,n-i) }, () => second.save(owner, pair(owner), a, b)));
    }
  }
  await registerMany(alice, 59);
  await assert.rejects(first.save(alice, pair(alice), a, b), { status: 429 });
  await registerMany(bob, 60);
  await registerMany("0x00000000000000000000000000000000000000cc", 40);
  await assert.rejects(first.save("new-wallet", pair("new-wallet"), a, b), { status: 429 });
  assert.deepEqual(await second.save(alice, p, a, b), initial);
});

test("expiry removes ciphertexts, results, history and prevents stale execution of a replaced UUID", { skip: !loopback }, async t => {
  const store = new RedisEngineStore(config()), p = pair(alice);
  const backdated = Date.now() - 24 * 60 * 60 * 1000 + 2000;
  const clock = t.mock.method(Date, "now", () => backdated);
  const first = await store.save(alice, p, a, b);
  clock.mock.restore();
  const job = await store.finish(alice, p.payloadId, first.commitment, output, 1);
  await delay(2250);
  await assert.rejects(store.inputs(alice, p.payloadId), { status: 404 });
  await assert.rejects(store.result(alice, job.id), { status: 404 });
  await assert.rejects(store.execution(alice, job.id), { status: 404 });
  assert.deepEqual(await store.history(alice), { executions: [], ciphertexts: [] });
  assert.deepEqual(await store.summary(alice), { executions: 0, pending: 0, activity: [] });
  await store.save(alice, p, b, a);
  await assert.rejects(store.finish(alice, p.payloadId, first.commitment, output, 1), { status: 404 });
});
