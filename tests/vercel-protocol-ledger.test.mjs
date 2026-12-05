import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { GET, POST } from "../app/api/protocol/assets/route.ts";
import { forwardTestnetAssets } from "../lib/assets/testnet-backend.ts";
import { getWorkspaceWalletStore } from "../lib/auth/workspace-store.ts";
import { assetSnapshot } from "../lib/assets/service.ts";
import { getProtocolDb, ProtocolStorageUnavailable } from "../lib/protocol/db.ts";
import { readOverview } from "../lib/protocol/overview.ts";

const wallet = "0x0000000000000000000000000000000000000001";
process.env.ZENO_DB_PATH = ":memory:";
process.env.ZENO_ASSET_NETWORK = "local";
process.env.ZENO_LOCAL_CHAINS = "0";

function mockNetworkProbes(t) {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { method } = JSON.parse(init.body);
    assert.ok(["eth_chainId", "eth_blockNumber"].includes(method));
    const chain = String(url).includes("testnet") ? 46630 : 4663;
    return Response.json({ result: method === "eth_blockNumber" ? "0x2a" : "0x" + chain.toString(16) });
  });
}

test("a Vercel function can report network status and an unconfigured asset without inventing a wallet history", async t => {
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "production";
  mockNetworkProbes(t);
  assert.throws(getProtocolDb, ProtocolStorageUnavailable);
  delete process.env.VERCEL;
  assert.throws(getProtocolDb, ProtocolStorageUnavailable);
  const overview = await readOverview(wallet);
  assert.equal(overview.metrics, null);
  assert.equal(overview.activity, null);
  assert.equal(overview.engineAvailable, false);
  assert.match(overview.historyError, /hosted Engine history/);
  assert.deepEqual(overview.networks.map(n => n.block), ["42", "42"]);
  const assets = await assetSnapshot({ address: wallet, chainId: 4663 });
  assert.equal(assets.available, false);
  assert.equal(assets.publicUnits, null);
  assert.match(assets.reason, /not configured/);
});

test("vercel dev on a local machine can still read the existing SQLite ledger", async t => {
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "development";
  mockNetworkProbes(t);
  assert.ok(getProtocolDb());
  const overview = await readOverview(wallet);
  assert.equal(overview.metrics.messages, 0);
  assert.deepEqual(overview.activity, []);
  assert.equal(overview.historyError, null);
});

test("the hosted Assets route uses the authenticated testnet backend for reads and wallet actions", async t => {
  const frontend = "https://workspace.example";
  const backend = "https://operator.example";
  const path = "/api/protocol/assets";
  // Keep requests and challenge/session writes inside the test when operators
  // also use this shell to start the hosted deployment.
  for (const key of ["ZENO_TESTNET_ASSET_BACKEND_ORIGIN", "ZENO_APP_ORIGIN", "VERCEL", "VERCEL_ENV",
    "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    const value = process.env[key];
    t.after(() => { if (value === undefined) delete process.env[key]; else process.env[key] = value; });
    delete process.env[key];
  }
  process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN = backend;
  process.env.ZENO_APP_ORIGIN = frontend;
  const store = getWorkspaceWalletStore();
  const wallet = privateKeyToAccount(generatePrivateKey());
  async function signIn(chainId) {
    const challenge = await store.issue(wallet.address, chainId, frontend, [chainId]);
    const verified = await store.verify(challenge.token, await wallet.signMessage({ message: challenge.message }), frontend, [chainId]);
    return verified.token;
  }
  const token = await signIn(46630);
  const otherChainToken = await signIn(4663);
  function request({ method = "GET", body, extraHeaders, query = "", session = token } = {}) {
    const headers = {
      cookie: `unrelated=private; zeno_wallet_session=${session}; zeno_wallet_challenge=private`,
      origin: frontend, authorization: "unused", "content-type": "application/json", ...extraHeaders,
    };
    return new NextRequest(frontend + path + query, { method, headers, body });
  }

  const snapshot = { available: true, chain: 46630, wallet: wallet.address.toLowerCase() };
  const calls = [];
  let reply = () => Response.json(snapshot);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), init });
    return reply();
  });
  const read = await GET(request({ query: "?balanceRef=1&discard=private" }));
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), snapshot);
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  assert.equal(calls[0].url, backend + path + "?balanceRef=1");
  assert.equal(calls[0].init.headers.get("cookie"), "zeno_wallet_session=" + token);
  assert.equal(calls[0].init.headers.has("authorization"), false);
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.cache, "no-store");
  const action = JSON.stringify({ action: "faucet" });
  const quote = { quote: { chainId: 46630 } };
  reply = () => Response.json(quote);
  const prepared = await POST(request({ method: "POST", body: action }));
  assert.equal(prepared.status, 200);
  assert.deepEqual(await prepared.json(), quote);
  assert.equal(calls[1].init.headers.get("origin"), frontend);
  assert.equal(calls[1].init.body, action);
  reply = () => Response.json({ error: "Settlement paused." }, { status: 400, headers: { "set-cookie": "unused=private" } });
  const failure = await POST(request({ method: "POST", body: action }));
  assert.equal(failure.status, 400);
  assert.deepEqual(await failure.json(), { error: "Settlement paused." });
  assert.equal(failure.headers.has("set-cookie"), false);

  assert.equal((await POST(request({ method: "POST", body: action, extraHeaders: { origin: "https://elsewhere.example" } }))).status, 403);
  assert.equal((await POST(request({ method: "POST", body: JSON.stringify({ value: "x".repeat(8192) }) }))).status, 400);
  assert.equal((await POST(request({ method: "POST", body: "broken" }))).status, 400);
  assert.equal((await GET(request({ session: "missing" }))).status, 401);
  assert.equal(await forwardTestnetAssets(request({ session: otherChainToken })), null);
  assert.equal((await GET(request({ extraHeaders: { "x-zeno-forwarded-assets": "1" } }))).status, 503);
  for (const invalid of [frontend, "https://user:pass@operator.example", "http://operator.example", backend + "/api", backend + "?key=private"]) {
    process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN = invalid;
    assert.equal((await GET(request())).status, 503);
  }
  assert.equal(calls.length, 3);

  process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN = backend;
  reply = () => Response.json({ ...snapshot, chain: 4663 });
  assert.equal((await GET(request())).status, 503);
  reply = () => new Response("<html>Host unavailable</html>");
  assert.equal((await GET(request())).status, 503);
  reply = () => Response.json({ ...snapshot, data: "x".repeat(1024 * 1024) });
  assert.equal((await GET(request())).status, 503);
  await store.revoke(token);
  assert.equal((await GET(request())).status, 401);
  delete process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN;
  assert.equal(await forwardTestnetAssets(request()), null);
});
