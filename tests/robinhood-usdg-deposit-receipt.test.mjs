import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, encodeEventTopics, encodeFunctionResult, parseAbi, parseAbiParameters, toFunctionSelector, toHex, zeroAddress, zeroHash } from "viem";
import { recoverShieldReceipt } from "../lib/usdg/deposit-receipt.ts";
import { shieldRequestId } from "../lib/usdg/bundle.ts";

const account = "0x" + "11".repeat(20), vault = "0x" + "22".repeat(20), other = "0x" + "33".repeat(20);
const word = value => toHex(value, { size: 32 });
const txHash = word(99), domain = word(77), checkpoint = word(20), included = word(30), nonce = word(567);
const amount = 12000000n, id = shieldRequestId(domain, account, nonce, amount);
const manifest = { available: true, chainId: 4663, vault, domain, blockNumber: "20", blockHash: checkpoint };
const abi = parseAbi([
  "event ShieldRequested(bytes32 indexed id,address indexed owner,bytes32 indexed nonce,uint256 amount)",
  "function domainSeparator() view returns (bytes32)", "function pendingShields(bytes32) view returns (address,uint256)",
]);

function depositEvent(change = {}) {
  const { actor = account, requestId = id, ...fields } = change;
  return {
    topics: encodeEventTopics({ abi, eventName: "ShieldRequested", args: { owner: actor, nonce, id: requestId } }),
    data: encodeAbiParameters(parseAbiParameters("uint256"), [amount]), address: vault, transactionHash: txHash,
    blockHash: included, blockNumber: "0x1e", logIndex: "0x0", transactionIndex: "0x0", removed: false, ...fields,
  };
}

function provider(change = {}) {
  let chainReads = 0;
  return {
    async request({ method, params }) {
      if (method === "eth_chainId") return toHex(++chainReads > 1 && change.switched ? 46630 : change.chainId ?? 4663);
      if (method === "eth_getTransactionReceipt") {
        assert.equal(params[0], txHash);
        if (change.missing) return null;
        return { status: "0x1", transactionHash: txHash, blockNumber: "0x1e", blockHash: included,
          logs: change.logs ?? [depositEvent()], ...change.receipt };
      }
      if (method === "eth_getBlockByNumber") {
        const [tag] = params;
        if (tag === "finalized") return { number: toHex(change.finalized ?? 40), hash: word(change.finalized ?? 40), transactions: [] };
        if (tag === "0x14") return { number: tag, hash: change.checkpoint ?? checkpoint, transactions: [] };
        assert.equal(tag, "0x1e");
        return { number: tag, hash: change.included ?? included, transactions: [] };
      }
      if (method === "eth_call") {
        const [{ data, to }, block] = params;
        assert.equal(to, vault);
        assert.equal(block, "latest");
        if (data === toFunctionSelector("domainSeparator()"))
          return encodeFunctionResult({ abi, functionName: "domainSeparator", result: change.domain ?? domain });
        assert.equal(data, toFunctionSelector("pendingShields(bytes32)") + id.slice(2));
        return encodeFunctionResult({ abi, functionName: "pendingShields", result: change.current ?? [account, amount] });
      }
      assert.fail("Unexpected wallet method " + method);
    },
  };
}

test("restores the owner's nonce, request ID and exact base units when admissions or issuer transfers are paused", async () => {
  for (const pause of [{}, { paused: true }, { issuerPaused: true }]) {
    const result = await recoverShieldReceipt(provider(), { ...manifest, ...pause }, account, " " + txHash + " ");
    assert.deepEqual(result, { id, nonce, amount, pending: true });
  }
});

test("a settled or refunded deposit returns its receipt details and clears pending", async () => {
  const result = await recoverShieldReceipt(provider({ current: [zeroAddress, 0n] }), manifest, account, txHash);
  assert.deepEqual(result, { id, nonce, amount, pending: false });
  for (const current of [[account, amount + 1n], [other, amount], [account, 0n]])
    await assert.rejects(recoverShieldReceipt(provider({ current }), manifest, account, txHash), /differs/);
});

test("rejects unrelated, reverted, unfinalized, removed, or ambiguous deposits", async () => {
  for (const change of [
    { missing: true }, { receipt: { status: "0x0" } }, { receipt: { transactionHash: word(98) } },
    { finalized: 29 }, { included: word(31) }, { checkpoint: word(19) }, { domain: word(76) },
    { logs: [] }, { logs: [depositEvent({ removed: true })] }, { logs: [depositEvent({ address: other })] },
    { logs: [depositEvent({ actor: other })] }, { logs: [depositEvent({ transactionHash: word(98) })] },
    { logs: [depositEvent({ requestId: zeroHash })] }, { logs: [depositEvent(), depositEvent()] },
    { logs: [depositEvent({ blockHash: word(31) })] }, { chainId: 46630 }, { switched: true },
  ]) await assert.rejects(recoverShieldReceipt(provider(change), manifest, account, txHash));
  await assert.rejects(recoverShieldReceipt(provider(), manifest, account, "0x12"), /32-byte transaction hash/);
});
