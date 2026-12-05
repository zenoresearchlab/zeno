import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  encodeAbiParameters, encodeDeployData, keccak256, padHex, parseAbiParameters, stringToHex, toHex, zeroHash,
} from "viem";
import { resolveUsdgDeployment } from "../lib/usdg/deployment.ts";

const vault = "0x" + "11".repeat(20), verifier = "0x" + "22".repeat(20), guardian = "0x" + "33".repeat(20);
const implementation = "0x" + "44".repeat(20), token = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const vaultCode = "0x60516000", verifierCode = "0x60526000", proxyCode = "0x60536000", implCode = "0x60546000";
const blockNumber = 900n, deploymentBlock = 800n, cap = 1000000n;
const blockHash = toHex(900, { size: 32 }), creationBlockHash = toHex(800, { size: 32 });
const deploymentTx = toHex(1, { size: 32 }), vaultCodeHash = keccak256(vaultCode), verifierCodeHash = keccak256(verifierCode);
const artifactManifestSha256 = "ab".repeat(32);
const pins = {
  ZENO_USDG_VAULT_ADDRESS: vault, ZENO_USDG_VERIFIER_ADDRESS: verifier,
  ZENO_USDG_VAULT_CODE_HASH: vaultCodeHash, ZENO_USDG_VERIFIER_CODE_HASH: verifierCodeHash,
  ZENO_USDG_VAULT_DEPLOYMENT_TX: deploymentTx,
  ZENO_USDG_ISSUER_IMPLEMENTATION: implementation, ZENO_USDG_ISSUER_IMPLEMENTATION_CODE_HASH: keccak256(implCode),
  ZENO_USDG_ISSUER_PROXY_CODE_HASH: keccak256(proxyCode), ZENO_USDG_ARTIFACT_MANIFEST_SHA256: artifactManifestSha256,
};
const body = JSON.parse(readFileSync(new URL("../lib/contracts/robinhood-usdg-vault.json", import.meta.url)));
const artifact = body.RobinhoodUsdGVerificationVault;
const creationInput = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: [verifier, verifierCodeHash, guardian, cap] });
const salt = keccak256(encodeAbiParameters(parseAbiParameters("address,address,bytes32,uint256"), [token, verifier, verifierCodeHash, cap]));
const typeHash = text => keccak256(stringToHex(text));
const domain = keccak256(encodeAbiParameters(parseAbiParameters("bytes32,bytes32,bytes32,uint256,address,bytes32"), [
  typeHash("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)"),
  typeHash("ZENO Robinhood USDG Vault"), typeHash("1"), 4663n, vault, salt,
]));

function fixture(change = {}) {
  let checkpointReads = 0;
  const checkpoint = { blockHash, requireCanonical: true };
  return {
    async getChainId() { return change.chainId ?? 4663; },
    async getBlock({ blockNumber: height, blockTag }) {
      if (height === 0n) return { number: 0n, hash: "0xaad15f3d702aaea00caf3e9bb56395efe9127bc3b31b24921abf1eee3409305c" };
      if (height === deploymentBlock) return { number: height, hash: change.inclusionHash ?? creationBlockHash };
      if (blockTag !== "finalized") {
        assert.equal(height, blockNumber);
        if (++checkpointReads === 2 && change.finalHash) return { number: height, hash: change.finalHash };
      }
      return { number: blockNumber, hash: blockHash };
    },
    async getCode({ address, ...at }) {
      assert.deepEqual(at, checkpoint);
      return { [token]: proxyCode, [implementation]: implCode, [vault]: vaultCode, [verifier]: verifierCode, ...change.code }[address];
    },
    async getStorageAt({ address, slot, ...at }) {
      assert.deepEqual(at, checkpoint);
      assert.equal(address, token);
      assert.equal(slot, "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc");
      return padHex(change.issuerImplementation ?? implementation, { size: 32 });
    },
    async readContract({ address, abi, functionName, ...at }) {
      assert.deepEqual(at, checkpoint);
      assert.ok(abi.some(entry => entry.name === functionName));
      if (address === token) return { symbol: "USDG", decimals: 6, paused: change.issuerPaused ?? false }[functionName];
      assert.equal(address, vault);
      return { CHAIN_ID: 4663n, USDG: token, verifier, verifierCodeHash, guardian, exposureCap: cap, domainSeparator: domain,
        paused: false, ...change.vaultState }[functionName];
    },
    async getTransaction({ hash }) {
      assert.equal(hash, deploymentTx);
      return { hash, to: null, input: creationInput, blockHash: creationBlockHash, blockNumber: deploymentBlock, ...change.tx };
    },
    async getTransactionReceipt({ hash }) {
      assert.equal(hash, deploymentTx);
      return { status: "success", to: null, transactionHash: hash, blockNumber: deploymentBlock, blockHash: creationBlockHash,
        contractAddress: vault, ...change.receipt };
    },
  };
}

test("resolves a direct compiler-matched creation and a finalized issuer and vault snapshot", async () => {
  const state = await resolveUsdgDeployment(pins, () => fixture({ issuerPaused: true }));
  assert.deepEqual(state, {
    available: true, chainId: 4663, token, vault, verifier, domain, paused: false, issuerPaused: true,
    vaultCodeHash, verifierCodeHash, proxyCodeHash: keccak256(proxyCode), implementation, implementationCodeHash: keccak256(implCode),
    artifactManifestSha256, blockNumber: blockNumber.toString(), blockHash,
  });
  const paused = await resolveUsdgDeployment(pins, () => fixture({ vaultState: { paused: true } }));
  assert.equal(paused.available, true);
  assert.equal(paused.paused, true);
  assert.equal(paused.issuerPaused, false);
});

test("an incomplete configuration, invalid hashes or reused addresses stop before contacting the provider", async () => {
  for (const env of [{}, { ...pins, ZENO_USDG_VAULT_ADDRESS: verifier }, { ...pins, ZENO_USDG_VERIFIER_ADDRESS: token },
    { ...pins, ZENO_USDG_ISSUER_PROXY_CODE_HASH: undefined }, { ...pins, ZENO_USDG_ISSUER_IMPLEMENTATION: vault },
    { ...pins, ZENO_USDG_ISSUER_IMPLEMENTATION_CODE_HASH: zeroHash }, { ...pins, ZENO_USDG_ARTIFACT_MANIFEST_SHA256: undefined },
    { ...pins, ZENO_USDG_ARTIFACT_MANIFEST_SHA256: "0x" + artifactManifestSha256 },
    { ...pins, ZENO_USDG_ARTIFACT_MANIFEST_SHA256: artifactManifestSha256.toUpperCase() },
    { ...pins, ZENO_USDG_VAULT_CODE_HASH: "0x11" }, { ...pins, ZENO_USDG_VERIFIER_CODE_HASH: zeroHash }]) {
    let calls = 0;
    const state = await resolveUsdgDeployment(env, () => { calls++; return fixture(); });
    assert.equal(calls, 0);
    assert.equal(state.available, false);
    assert.deepEqual(Object.keys(state).sort(), ["available", "reason"]);
  }
});

test("issuer upgrades require a matching release even when token metadata and implementation code are unchanged", async () => {
  const replacement = "0x" + "55".repeat(20);
  for (const change of [
    { issuerImplementation: replacement, code: { [replacement]: implCode } },
    { code: { [implementation]: "0x60026000" } }, { code: { [token]: "0x60016000" } },
  ]) {
    const state = await resolveUsdgDeployment(pins, () => fixture(change));
    assert.equal(state.available, false);
    assert.match(state.reason, /issuer contracts differ/);
    assert.deepEqual(Object.keys(state).sort(), ["available", "reason"]);
  }
});

test("rejects configuration drift, mismatched creation, checkpoint changes and unfinalized receipts", async () => {
  for (const change of [
    { chainId: 46630 }, { code: { [vault]: "0x" } }, { code: { [verifier]: "0x60006000" } },
    { vaultState: { verifier: vault } }, { vaultState: { verifierCodeHash: zeroHash } }, { vaultState: { USDG: vault } },
    { vaultState: { domainSeparator: zeroHash } }, { vaultState: { exposureCap: cap + 1n } },
    { tx: { input: "0x00" } }, { receipt: { status: "reverted" } }, { receipt: { contractAddress: verifier } },
    { receipt: { blockNumber: blockNumber + 1n } }, { inclusionHash: zeroHash }, { finalHash: zeroHash },
  ]) {
    const state = await resolveUsdgDeployment(pins, () => fixture(change));
    assert.equal(state.available, false, JSON.stringify(change, (_, value) => typeof value === "bigint" ? value.toString() : value));
    assert.deepEqual(Object.keys(state).sort(), ["available", "reason"]);
  }
});

test("the public error omits upstream exception details", async () => {
  const state = await resolveUsdgDeployment(pins, () => { throw new Error("raw transport diagnostic"); });
  assert.equal(state.available, false);
  assert.doesNotMatch(state.reason, /raw transport diagnostic/);
});
