import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { inspectWorkspace } from "../lib/protocol/public-status.ts";
import { getProtocolDb } from "../lib/protocol/db.ts";
import { getWorkspaceWalletStore } from "../lib/auth/workspace-store.ts";
import { RedisWalletStorage, redisWalletConfig } from "../lib/auth/redis.ts";

const origin = "https://workspace.example.test";
const chain = 4663;
const allowed = [chain];
const restToken = "disposable-wallet-test";
const fixtureUrl = "https://wallet-store.example.test/";

// Model the REST provider's atomic command results in memory for ordinary test runs.
// The same wallet scenarios can be executed against a disposable local Valkey REST endpoint.
function mockRest(t) {
  const records = new Map();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, fixtureUrl);
    assert.equal(init.method, "POST");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + restToken);
    const [command, ...params] = JSON.parse(init.body);
    let result;
    if (command === "DEL") {
      result = params.filter(key => records.delete(key)).length;
    } else {
      assert.equal(command, "EVAL");
      const [, count, ...rest] = params;
      const [key, second, third] = rest.slice(0, count);
      const args = rest.slice(count);
      assert.match(key, /^zeno:wallet:v1:\{[a-f\d]{64}\}:(?:challenge|session|rate):[a-f\d]{64}$/);
      const entry = records.get(key);
      if (args.length === 0) {
        result = entry && entry.until > Date.now() ? entry.value : null;
      } else if (args.length === 1) {
        const now = Number(args[0]);
        const counter = entry && entry.until > now ? entry : { hits: 0, until: now + 60000 };
        result = ++counter.hits;
        records.set(key, counter);
      } else if (args.length === 2) {
        result = records.has(key) ? 0 : 1;
        if (result) {
          records.set(key, { value: args[0], until: Number(args[1]) });
          if (second) records.delete(second);
        }
      } else {
        assert.equal(args.length, 3);
        result = entry?.value === args[0] && entry.until > Date.now() && !records.has(second) ? 1 : 0;
        if (result) {
          records.delete(key);
          if (third) records.delete(third);
          records.set(second, { value: args[1], until: Number(args[2]) });
        }
      }
    }
    return Response.json({ result });
  });
}

function stores(t) {
  const liveTestUrl = process.env.ZENO_TEST_REDIS_REST_LOOPBACK;
  if (liveTestUrl) assert.equal(new URL(liveTestUrl).hostname, "127.0.0.1");
  else mockRest(t);
  const env = {
    VERCEL: "1",
    UPSTASH_REDIS_REST_URL: liveTestUrl ?? fixtureUrl,
    UPSTASH_REDIS_REST_TOKEN: restToken,
    ZENO_AUTH_NAMESPACE: "test-" + randomUUID(),
  };
  const disk = () => assert.fail("Hosted authentication must not open a function-local database");
  return {
    first: getWorkspaceWalletStore(env, disk),
    second: getWorkspaceWalletStore(env, disk),
    otherSite: getWorkspaceWalletStore({ ...env, ZENO_AUTH_NAMESPACE: env.ZENO_AUTH_NAMESPACE + "-preview" }, disk),
  };
}

test("hosted workers consume a wallet challenge once, rotate sessions and share logout immediately", async t => {
  const { first, second, otherSite } = stores(t);
  assert.equal(await first.checkChallengeStorage(), true);
  const wallet = privateKeyToAccount(generatePrivateKey());
  const issue = previous => first.issue(wallet.address, chain, origin, allowed, previous);
  const sign = challenge => wallet.signMessage({ message: challenge.message });
  const obsolete = await issue();
  const challenge = await issue(obsolete.token);
  await assert.rejects(second.verify(obsolete.token, await sign(obsolete), origin, allowed), { status: 401 });
  const signature = await sign(challenge);
  const otherWallet = privateKeyToAccount(generatePrivateKey());
  const wrongSignature = await otherWallet.signMessage({ message: challenge.message });
  await assert.rejects(second.verify(challenge.token, wrongSignature, origin, allowed), { status: 401 });
  await assert.rejects(second.verify(challenge.token, signature, origin, []), { status: 401 });
  await assert.rejects(second.verify(challenge.token, signature, "https://other.example.test", allowed), { status: 401 });
  await assert.rejects(otherSite.verify(challenge.token, signature, origin, allowed), { status: 401 });
  const attempts = await Promise.allSettled([
    second.verify(challenge.token, signature, origin, allowed),
    first.verify(challenge.token, signature, origin, allowed),
  ]);
  assert.equal(attempts.filter(item => item.status === "fulfilled").length, 1);
  assert.equal(attempts.find(item => item.status === "rejected").reason.status, 401);
  const signedIn = attempts.find(item => item.status === "fulfilled").value;
  assert.equal(signedIn.session.address, wallet.address);
  assert.deepEqual(await first.read(signedIn.token), signedIn.session);
  assert.equal(await otherSite.read(signedIn.token), null);
  const renew = await issue();
  const rotated = await second.verify(renew.token, await sign(renew), origin, allowed, signedIn.token);
  assert.equal(await first.read(signedIn.token), null);
  assert.deepEqual(await first.read(rotated.token), rotated.session);
  const pending = await issue();
  await first.revoke(rotated.token, pending.token);
  assert.equal(await second.read(rotated.token), null);
  await assert.rejects(second.verify(pending.token, await sign(pending), origin, allowed), { status: 401 });
});

test("wallet API rate limits are shared across workers and scoped to the deployment", async t => {
  const { first, second, otherSite } = stores(t);
  await first.limit("gateway:read:wallet", 2);
  await second.limit("gateway:read:wallet", 2);
  await assert.rejects(first.limit("gateway:read:wallet", 2), { status: 429 });
  await otherSite.limit("gateway:read:wallet", 2);
  await second.limit("gateway:write:wallet", 2);
});

test("hosted storage accepts matching Marketplace credentials and normalizes provider failures", async t => {
  const env = { VERCEL: "1", KV_REST_API_URL: fixtureUrl, KV_REST_API_TOKEN: restToken };
  const disk = () => assert.fail("A hosted deployment must not fall back to the local database");
  assert.throws(() => getWorkspaceWalletStore({ VERCEL: "1" }, disk), { status: 503 });
  assert.throws(() => getWorkspaceWalletStore({ VERCEL_ENV: "preview" }, disk), { status: 503 });
  assert.equal(redisWalletConfig(env).url, fixtureUrl);
  const production = { ...env, VERCEL_PROJECT_ID: "test-project", VERCEL_ENV: "production" };
  const publicScope = redisWalletConfig(production).namespace;
  assert.equal(redisWalletConfig({ ...production, VERCEL_URL: "new-deployment.example.test" }).namespace, publicScope);
  assert.notEqual(redisWalletConfig({ ...production, VERCEL_ENV: "preview" }).namespace, publicScope);
  assert.throws(() => redisWalletConfig({ ...env, UPSTASH_REDIS_REST_TOKEN: restToken }), { status: 503 });
  assert.throws(() => redisWalletConfig({ ...env, KV_REST_API_URL: "http://remote.example.test" }), { status: 503 });
  const redis = new RedisWalletStorage(fixtureUrl, restToken, randomUUID());
  const upstream = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Internal provider detail" }));
  const checkOutage = () => assert.rejects(redis.session("0".repeat(64)), error => {
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /Internal provider detail|disposable-wallet-test/);
    return true;
  });
  await checkOutage();
  upstream.mock.mockImplementation(async () => { throw Error("Internal provider detail"); });
  await checkOutage();
});

test("anonymous status checks coalesce probes and expose only verified public fields", async t => {
  for (const name of ["ZENO_DB_PATH", "VERCEL", "VERCEL_ENV", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL", "KV_REST_API_TOKEN", "ZENO_USDG_VAULT_ADDRESS", "ZENO_TESTNET_ASSET_BACKEND_ORIGIN"]) {
    const previous = process.env[name];
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
    delete process.env[name];
  }
  process.env.ZENO_DB_PATH = ":memory:";
  const origin = "https://operator.example";
  process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN = origin;
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const installation = {
    chainId: 46630, status: "verified-installation", walletAccess: "public", admission: "open",
    token: "0x0000000000000000000000000000000000000001", vault: "0x0000000000000000000000000000000000000002",
    deploymentTx: "0x" + "ab".repeat(32), maxShieldUnits: "10000000000",
  };
  let calls = 0;
  let payload = { ...installation, privateField: "private-test-marker" };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), origin + "/api/status/operator");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).has("cookie"), false);
    assert.equal(new Headers(init.headers).has("authorization"), false);
    calls++;
    return Response.json(payload);
  });
  const [first, second] = await Promise.all([inspectWorkspace(), inspectWorkspace()]);
  assert.deepEqual(first, second);
  assert.equal(calls, 1);
  assert.equal(first.walletSignIn.sessionStorage, "writable");
  assert.deepEqual(first.engine, { evaluator: "loaded", storage: "readable", app: "/dashboard/engine" });
  assert.equal(first.usdgMainnet.status, "not-configured");
  assert.equal(first.mockUsdcTestnet.vault, installation.vault);
  assert.equal(first.mockUsdcTestnet.settlement, "checked-after-sign-in");
  assert.doesNotMatch(JSON.stringify(first), /private-test-marker|operator\.example/);
  assert.equal(getProtocolDb().prepare("SELECT COUNT(*) AS n FROM wallet_challenges WHERE origin=?").get("https://status.invalid").n, 0);

  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "production";
  process.env.ZENO_USDG_VAULT_ADDRESS = "incomplete-release";
  payload = { ...installation, deploymentTx: "private-test-marker" };
  now += 61_000;
  const stale = await inspectWorkspace();
  assert.equal(calls, 2);
  assert.equal(stale.walletSignIn.sessionStorage, "unavailable");
  assert.deepEqual(stale.engine, { evaluator: "loaded", storage: "unavailable", app: "/dashboard/engine" });
  assert.equal(stale.usdgMainnet.status, "unverified");
  assert.equal(stale.mockUsdcTestnet.status, "unverified");
  assert.doesNotMatch(JSON.stringify(stale), /private-test-marker|incomplete-release/);
});
