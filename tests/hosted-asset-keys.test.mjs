import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { redisCommand } from "../lib/protocol/redis-rest.ts";
import { createAssetKeyPolicy } from "../lib/assets/key-policy.ts";
import { wrappedAssetKeys } from "../lib/assets/wrapped-keys.ts";

const loopback = process.env.ZENO_TEST_REDIS_REST_LOOPBACK;
if (loopback) assert.equal(new URL(loopback).hostname, "127.0.0.1");
const generate = () => ({
  version: 1, secret: randomUUID(), admission: randomUUID(), authentication: randomBytes(32).toString("hex"),
});
const secret = () => randomBytes(32).toString("hex");
const forbidden = () => { throw new Error("Existing state must use its original key."); };
function config() {
  const slot = "{" + randomUUID() + "}";
  return { url: loopback ?? "https://keys.example.invalid", token: "disposable-wallet-test",
    kmsKey: slot + ":key", ledgerGuard: slot + ":rows" };
}

test("asset key wrapping isolates namespaces and rejects missing, wrong or altered key material", async t => {
  const c = config(), wrap = secret(), keys = generate();
  for (const invalid of [undefined, "", "short", "0x" + wrap, "x".repeat(64)])
    assert.throws(() => wrappedAssetKeys(c, invalid), /Asset key service unavailable/);
  let saved;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    // Observe the full request as a remote storage provider would.
    for (const sensitive of [wrap, keys.secret, keys.admission, keys.authentication])
      assert.equal(init.body.includes(sensitive), false);
    const args = JSON.parse(init.body);
    if (args.length === 9 && args[2] === 3) saved = args.slice(-2);
    return Response.json({ result: saved ?? 0 });
  });
  assert.deepEqual(await wrappedAssetKeys(c, wrap).provision(() => keys, false), keys);
  assert.deepEqual(await wrappedAssetKeys(c, wrap).provision(forbidden, true), keys);
  await assert.rejects(wrappedAssetKeys(c, secret()).provision(forbidden, true), /unavailable/);
  await assert.rejects(wrappedAssetKeys(config(), wrap).provision(forbidden, true), /unavailable/);
  const bytes = Buffer.from(saved[0], "base64");
  bytes[bytes.length - 1] ^= 1;
  // An attacker able to replace the stored digest still cannot forge a valid tag.
  saved[0] = bytes.toString("base64");
  saved[1] = createHash("sha256").update(saved[0]).digest("hex");
  await assert.rejects(wrappedAssetKeys(c, wrap).provision(forbidden, true), /unavailable/);
});

test("competing cold starts select one permanent capsule and refuse replacement after data loss", { skip: !loopback }, async () => {
  const c = config(), wrap = secret(), store = () => wrappedAssetKeys(c, wrap);
  const first = store(), second = store();
  const [left, right] = await Promise.all([first.provision(generate, false), second.provision(generate, false)]);
  assert.deepEqual(left, right);
  await first.check();
  await second.check();
  assert.deepEqual(await store().provision(forbidden, true), left);
  const command = (...args) => redisCommand(c.url, c.token, args);
  assert.equal(await command("PTTL", c.kmsKey), -1);
  assert.equal(await command("PTTL", c.kmsKey + ":identity"), -1);
  await command("EVAL", "return redis.call('SET', KEYS[1], 'corrupted')", 1, c.kmsKey);
  await assert.rejects(first.check(), /unavailable/);
  await assert.rejects(store().provision(generate, true), /unavailable/);
  await command("DEL", c.kmsKey);
  await assert.rejects(first.check(), /unavailable/);
  await assert.rejects(store().provision(generate, false), /unavailable/);
  await command("DEL", c.kmsKey + ":identity");
  await assert.rejects(store().provision(generate, true), /unavailable/);
  await command("EVAL", "return redis.call('HSET', KEYS[1], 'existing', 1)", 1, c.ledgerGuard);
  await assert.rejects(store().provision(generate, false), /unavailable/);
});

test("exit admission compares the signed-in owner's encrypted balance without returning its amount", async t => {
  const previous = process.env.ZENO_ASSET_NETWORK;
  process.env.ZENO_ASSET_NETWORK = "robinhood-testnet";
  t.after(() => {
    if (previous === undefined) delete process.env.ZENO_ASSET_NETWORK;
    else process.env.ZENO_ASSET_NETWORK = previous;
  });
  const owner = "0x" + "11".repeat(20), other = "0x" + "22".repeat(20), chain = 46630;
  const storage = {
    hostedExits: true,
    sampleCipher: () => null,
    provision: create => create(),
    session: async token => token === "alice" ? { address: owner, chainId: chain } : null,
    canReadTransfer: forbidden,
  };
  const policy = await createAssetKeyPolicy(storage);
  const amount = await policy({ action: "public", units: "17", binding: "0x" + "23".repeat(32) });
  const balance = await policy({
    action: "transition", owner, chain, amount, direction: "credit", previous: null, candidate: JSON.parse(amount).cipher,
  });
  const command = { action: "checkExit", token: "alice", owner, chain, balance, units: "17" };
  assert.equal(await policy(command), "full");
  assert.equal(await policy({ ...command, units: "16" }), "partial");
  assert.equal(await policy({ ...command, units: "18" }), "insufficient");
  await assert.rejects(policy({ ...command, token: "unknown" }));
  await assert.rejects(policy({ ...command, owner: other }));
  await assert.rejects(policy({ ...command, units: "0" }));
  await assert.rejects(policy({ ...command, balance: amount }));
  const local = await createAssetKeyPolicy({ ...storage, hostedExits: false });
  await assert.rejects(local(command), /not authorized/);
});
