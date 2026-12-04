import assert from "node:assert/strict";
import test from "node:test";
import { createPublicClient, custom, encodeFunctionResult, keccak256, parseAbi, toFunctionSelector, toHex } from "viem";
import { inspectMainnetUsdg } from "../scripts/robinhood-usdg-preflight.ts";

const token = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const genesisHash = "0xaad15f3d702aaea00caf3e9bb56395efe9127bc3b31b24921abf1eee3409305c";
const implementation = "0x1111111111111111111111111111111111111111";
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const blockNumber = 123456n;
const blockHash = toHex(301, { size: 32 });
const proxyCode = "0x60016000";
const implementationCode = "0x60026000";
const abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function paused() view returns (bool)",
]);
const functions = new Map(abi.map(item => [toFunctionSelector(item), item.name]));

function fixture(overrides = {}) {
  const state = {
    chainId: 4663, genesisHash, finalizedNumber: blockNumber, finalizedHash: blockHash,
    checkpointHash: blockHash, proxyCode, implementationCode,
    slot: "0x" + "0".repeat(24) + implementation.slice(2),
    symbol: "USDG", decimals: 6, paused: false, ...overrides,
  };
  const reads = [];
  async function request({ method, params }) {
    if (method === "eth_chainId") {
      reads.push("chain");
      return toHex(state.chainId);
    }
    if (method === "eth_getBlockByNumber") {
      const [tag] = params;
      if (tag === "0x0") {
        reads.push("genesis");
        return { number: "0x0", hash: state.genesisHash, transactions: [] };
      }
      if (tag === "finalized") {
        reads.push("finalized");
        const number = state.finalizedNumber === null ? null : toHex(state.finalizedNumber);
        return { number, hash: state.finalizedHash, transactions: [] };
      }
      assert.equal(tag, toHex(blockNumber));
      reads.push("checkpoint");
      return { number: tag, hash: state.checkpointHash, transactions: [] };
    }

    assert.deepEqual(params.at(-1), { blockHash, requireCanonical: true }, method + " must use the finalized canonical hash");
    if (method === "eth_getCode") {
      const address = params[0].toLowerCase();
      assert.ok(address === token.toLowerCase() || address === implementation);
      reads.push(address === implementation ? "implementation code" : "proxy code");
      return address === implementation ? state.implementationCode : state.proxyCode;
    }
    if (method === "eth_getStorageAt") {
      assert.equal(params[0].toLowerCase(), token.toLowerCase());
      assert.equal(params[1], implementationSlot);
      reads.push("implementation slot");
      if (state.archiveError) throw state.archiveError;
      return state.slot;
    }
    if (method === "eth_call") {
      assert.equal(params[0].to.toLowerCase(), token.toLowerCase());
      const functionName = functions.get(params[0].data);
      assert.ok(functionName, "unexpected USDG contract call");
      reads.push(functionName);
      return encodeFunctionResult({ abi, functionName, result: state[functionName] });
    }
    assert.fail("Unexpected RPC method: " + method);
  }
  const client = createPublicClient({ transport: custom({ request }, { retryCount: 0 }), cacheTime: 0 });
  return { client, reads };
}

test("observes the issuer proxy and implementation at a single finalized Robinhood checkpoint", async () => {
  const { client, reads } = fixture();
  const observation = await inspectMainnetUsdg(client);
  assert.equal(observation.chainId, 4663);
  assert.equal(observation.token, token);
  assert.equal(observation.implementation, implementation);
  assert.equal(observation.symbol, "USDG");
  assert.equal(observation.decimals, 6);
  assert.equal(observation.paused, false);
  assert.equal(observation.blockNumber, blockNumber.toString());
  assert.equal(observation.blockHash, blockHash);
  assert.equal(observation.proxyCodeHash, keccak256(proxyCode));
  assert.equal(observation.implementationCodeHash, keccak256(implementationCode));
  assert.deepEqual(reads.slice(0, 3), ["chain", "genesis", "finalized"]);
  assert.equal(reads.at(-1), "checkpoint");
  assert.deepEqual(reads.slice(3, -1).sort(), ["decimals", "implementation code", "implementation slot", "paused", "proxy code", "symbol"]);
});

test("does not read token state on the wrong chain or genesis", async () => {
  const wrongChain = fixture({ chainId: 46630 });
  await assert.rejects(inspectMainnetUsdg(wrongChain.client), /chain ID/);
  assert.deepEqual(wrongChain.reads, ["chain"]);
  const wrongGenesis = fixture({ genesisHash: blockHash });
  await assert.rejects(inspectMainnetUsdg(wrongGenesis.client), /genesis/);
  assert.deepEqual(wrongGenesis.reads, ["chain", "genesis"]);
});

test("requires a complete finalized block and a matching checkpoint after all reads", async () => {
  for (const override of [{ finalizedNumber: null }, { finalizedHash: null }]) {
    await assert.rejects(inspectMainnetUsdg(fixture(override).client), /Incomplete finalized block/);
  }
  await assert.rejects(inspectMainnetUsdg(fixture({ checkpointHash: genesisHash }).client), /checkpoint changed/);
});

test("rejects missing code, absent or malformed implementation slots, and incorrect metadata", async () => {
  const examples = [
    [{ proxyCode: "0x" }, /No USDG proxy code/],
    [{ slot: undefined }, /Invalid proxy implementation slot/],
    [{ slot: "0x12" }, /Invalid proxy implementation slot/],
    [{ slot: "0x" + "11".repeat(32) }, /Invalid proxy implementation slot/],
    [{ slot: toHex(0, { size: 32 }) }, /Missing proxy implementation address/],
    [{ implementationCode: "0x" }, /No code at the proxy implementation/],
    [{ symbol: "MOCK" }, /Unexpected USDG metadata/],
    [{ decimals: 18 }, /Unexpected USDG metadata/],
  ];
  for (const [override, message] of examples) {
    await assert.rejects(inspectMainnetUsdg(fixture(override).client), message);
  }
});

test("propagates inaccessible historical state without falling back to a latest read", async () => {
  const { client, reads } = fixture({ archiveError: new Error("Finalized archive state unavailable") });
  await assert.rejects(inspectMainnetUsdg(client), /archive state unavailable/);
  assert.ok(!reads.includes("checkpoint"));
});

test("reports a paused issuer token even when both code and metadata match", async () => {
  const { client } = fixture({ paused: true });
  assert.equal((await inspectMainnetUsdg(client)).paused, true);
});
