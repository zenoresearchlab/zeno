import assert from "node:assert/strict";
import test from "node:test";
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
  assert.match(overview.historyError, /shared protocol ledger/);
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
