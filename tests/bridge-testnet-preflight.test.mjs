import assert from "node:assert/strict";
import test from "node:test";
import { toFunctionSelector, toHex } from "viem";
import { inspectPublicBridge } from "../scripts/bridge-testnet-preflight.mjs";

const send = 11, receive = 22, blocked = 33;
const abiWord = (number) => toHex(number, { size: 32 });
const hash = abiWord(41);
const expectedMethods = new Set(["eth_chainId", "eth_getBlockByNumber", "eth_getCode", "eth_call"]);

function fixture(mode) {
  const calls = [];
  async function fetchFn(url, options) {
    const { id, method, params } = JSON.parse(options.body);
    const host = new URL(url).hostname;
    const robinhood = host === "rpc.testnet.chain.robinhood.com";
    calls.push({ host, method });
    assert.ok(expectedMethods.has(method), `Unexpected RPC method ${method}`);
    let result;
    if (method === "eth_chainId") {
      if (mode === "fallback" && host === "ethereum-sepolia-rpc.publicnode.com") result = "0x1";
      else result = toHex(robinhood ? 46630 : 11155111);
    }
    if (method === "eth_getBlockByNumber") {
      const different = mode === "reorg" && robinhood && params[0] === "0x12";
      result = { hash: different ? abiWord(42) : hash, number: "0x12", transactions: [] };
    }
    if (method === "eth_getCode") {
      assert.equal(params[1], "0x12");
      result = "0x6000";
    }
    if (method === "eth_call") {
      const [{ data }, block] = params;
      assert.equal(block, "0x12");
      const selector = data.slice(0, 10);
      const values = new Map([
        [toFunctionSelector("eid()"), robinhood ? 40451 : 40161],
        [toFunctionSelector("isSupportedEid(uint32)"), 1],
        [toFunctionSelector("defaultSendLibrary(uint32)"), mode === "blocked" && robinhood ? blocked : send],
        [toFunctionSelector("defaultReceiveLibrary(uint32)"), receive],
        [toFunctionSelector("blockedLibrary()"), blocked],
      ]);
      if (data.length > 10) assert.equal(Number(BigInt(`0x${data.slice(10)}`)), robinhood ? 40161 : 40451);
      assert.ok(values.has(selector), "Unexpected endpoint method");
      result = abiWord(values.get(selector));
    }
    return Response.json({ jsonrpc: "2.0", id, result });
  }
  return { calls, fetchFn };
}

test("verified defaults on both networks keep the public asset transfer unavailable", async () => {
  const { fetchFn } = fixture("ready");
  const report = await inspectPublicBridge(fetchFn);
  assert.equal(report.bothEndpointsHaveDeployedUnblockedDefaults, true);
  assert.deepEqual(report.directions.map(item => item.eid), [40451, 40161]);
  assert.equal(report.zenoPublicAssetTransfer, "Unavailable");
});

test("a configured blocked send library overrides a positive isSupportedEid response", async () => {
  const report = await inspectPublicBridge(fixture("blocked").fetchFn);
  assert.equal(report.directions[0].isSupportedEid, true);
  assert.equal(report.directions[0].defaultSendLibrary.status, "blocked");
  assert.equal(report.bothEndpointsHaveDeployedUnblockedDefaults, false);
});

test("a changed finalized checkpoint leaves the path evidence inconclusive", async () => {
  const report = await inspectPublicBridge(fixture("reorg").fetchFn);
  assert.equal(report.bothEndpointsHaveDeployedUnblockedDefaults, null);
  assert.match(report.directions[0].attempts[0].error, /checkpoint changed/);
  assert.equal(report.directions[1].defaultsPresent, true);
});

test("an incorrect Sepolia chain identity triggers a fresh check at the fallback host", async () => {
  const { fetchFn, calls } = fixture("fallback");
  const report = await inspectPublicBridge(fetchFn);
  assert.equal(report.bothEndpointsHaveDeployedUnblockedDefaults, true);
  assert.equal(report.directions[1].rpc, "https://sepolia.gateway.tenderly.co");
  assert.deepEqual(calls.filter(call => call.host === "ethereum-sepolia-rpc.publicnode.com").map(call => call.method), ["eth_chainId"]);
});
