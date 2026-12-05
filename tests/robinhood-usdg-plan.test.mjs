import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  encodeAbiParameters, formatEther, getAddress, getContractAddress, keccak256, maxUint256,
  padHex, parseAbiParameters, toHex, zeroAddress, zeroHash,
} from "viem";
import { parseUsdgPlanArgs, planUsdgVault, planUsdgVerifier } from "../scripts/robinhood-usdg-plan.ts";
import { compileVerifierSource } from "../proofs/usdg/compile-verifier.mjs";

const token = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const genesis = "0xaad15f3d702aaea00caf3e9bb56395efe9127bc3b31b24921abf1eee3409305c";
const implementation = getAddress("0x" + "12".repeat(20));
const verifier = getAddress("0x" + "23".repeat(20));
const verifierCode = "0x60036000";
const expectedHash = keccak256(verifierCode);
const guardian = getAddress("0x" + "34".repeat(20));
const sender = getAddress("0x" + "45".repeat(20));
const blockHash = toHex(300, { size: 32 });
const blockNumber = 1234n;

function args(changes = {}) {
  const fields = {
    sender, verifier, "verifier-code-hash": expectedHash, guardian, "cap-units": "5000000", ...changes,
  };
  return Object.entries(fields).flatMap(([name, value]) => value === undefined ? [] : ["--" + name, value]);
}

function fixture(overrides = {}) {
  const state = { chain: 4663, paused: false, balance: 987654321n, verifierCode, ...overrides };
  const estimates = [];
  const permittedCode = new Map([[token, "0x60016000"], [implementation, "0x60026000"], [verifier, state.verifierCode]]);
  const client = {
    async getChainId() { return state.chain; },
    async getBlock(request) {
      if (request.blockNumber === 0n) return { number: 0n, hash: genesis };
      if (request.blockTag !== "finalized") assert.deepEqual(request, { blockNumber });
      return { number: blockNumber, hash: blockHash };
    },
    async getCode({ address, ...at }) {
      assert.deepEqual(at, { blockHash, requireCanonical: true });
      assert.ok(permittedCode.has(address));
      return permittedCode.get(address);
    },
    async getStorageAt({ address, blockHash: hash, requireCanonical }) {
      assert.equal(address, token);
      assert.equal(hash, blockHash);
      assert.equal(requireCanonical, true);
      return padHex(implementation, { size: 32 });
    },
    async readContract({ address, functionName, blockHash: hash, requireCanonical }) {
      assert.equal(address, token);
      assert.equal(hash, blockHash);
      assert.equal(requireCanonical, true);
      const metadata = { symbol: "USDG", decimals: 6, paused: state.paused };
      assert.ok(Object.hasOwn(metadata, functionName));
      return metadata[functionName];
    },
    async getTransactionCount(request) { assert.deepEqual(request, { address: sender, blockTag: "pending" }); return 17; },
    async getBalance(request) { assert.deepEqual(request, { address: sender, blockTag: "pending" }); return state.balance; },
    async getGasPrice() { return 1000n; },
    async estimateGas(request) { estimates.push(request); return 101n; },
  };
  return { client, estimates };
}

test("plans the compiled vault with the reviewed constructor inputs and explicit gas ceiling", async () => {
  const { client, estimates } = fixture({ balance: 122000n });
  const plan = await planUsdgVault(client, args());
  const file = new URL("../lib/contracts/robinhood-usdg-vault.json", import.meta.url);
  const { RobinhoodUsdGVerificationVault: artifact } = JSON.parse(await readFile(file, "utf8"));
  const constructor = encodeAbiParameters(
    parseAbiParameters("address, bytes32, address, uint256"), [verifier, expectedHash, guardian, 5000000n],
  );
  const data = artifact.bytecode + constructor.slice(2);
  assert.deepEqual(estimates, [{ account: sender, data, value: 0n, blockTag: "pending" }]);
  assert.deepEqual(plan.transaction, {
    chainId: toHex(4663), from: sender, nonce: "0x11", value: "0x0",
    data, gas: toHex(122n), gasPrice: toHex(1000n),
  });
  assert.equal(plan.chainId, 4663);
  assert.equal(plan.creationDataHash, keccak256(data));
  assert.equal(plan.predictedVault, getContractAddress({ from: sender, nonce: 17n }));
  assert.equal(plan.verifierCodeHash, expectedHash);
  assert.equal(plan.exposureCapUnits, "5000000");
  assert.equal(plan.tokenObservation.blockHash, blockHash);
  assert.equal(plan.estimatedFeeWei, "101000");
  assert.equal(plan.estimatedFeeETH, formatEther(101000n));
  assert.equal(plan.maximumFeeWei, "122000");
  assert.equal(plan.maximumFeeETH, formatEther(122000n));
  assert.equal(plan.funded, true);
});

test("an insufficient pending balance is reflected in the unsigned plan", async () => {
  assert.equal((await planUsdgVault(fixture({ balance: 121999n }).client, args())).funded, false);
});

test("verifier planning binds its creation bytecode to both release pins before quoting the transaction", async t => {
  const dir = await mkdtemp(join(tmpdir(), "zeno-usdg-verifier-plan-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const name = "GeneratedGroth16Verifier.sol";
  const source = `pragma solidity ^0.8.28;
    contract Groth16Verifier {
      function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[15] calldata)
        external pure returns (bool) { return false; }
    }`;
  const sha256 = value => createHash("sha256").update(value).digest("hex");
  const artifact = compileVerifierSource(source);
  const fields = { profile: "supplied-ceremony", publicSignals: 15, sha256: { [name]: sha256(source) },
    phase1Contributions: 2, phase2Contributions: 2 };
  const sourceFile = join(dir, name), manifestFile = join(dir, "manifest.json");
  await writeFile(sourceFile, source);
  const { client, estimates } = fixture();
  function plan(pin, codeHash = artifact.runtimeCodeHash) {
    return planUsdgVerifier(client, ["--sender", sender, "--artifacts", dir, "--manifest-sha256", pin,
      "--verifier-code-hash", codeHash]);
  }

  const manifest = JSON.stringify(fields);
  await writeFile(manifestFile, manifest);
  await assert.rejects(plan("12".repeat(32)), /manifest differs/);
  await assert.rejects(plan(sha256(manifest), expectedHash), /Rebuilt verifier runtime/);
  await writeFile(sourceFile, source + "\n");
  await assert.rejects(plan(sha256(manifest)), /source differs/);
  await writeFile(sourceFile, source);
  const devManifest = JSON.stringify({ ...fields, profile: "development-only" });
  await writeFile(manifestFile, devManifest);
  await assert.rejects(plan(sha256(devManifest)), /supplied-ceremony/);
  for (const phase of ["phase1Contributions", "phase2Contributions"]) {
    const importedDev = JSON.stringify({ ...fields, [phase]: 1 });
    await writeFile(manifestFile, importedDev);
    await assert.rejects(plan(sha256(importedDev)), /multiparty ceremony/);
  }
  assert.equal(estimates.length, 0);

  await writeFile(manifestFile, manifest);
  const result = await plan(sha256(manifest));
  assert.equal(result.kind, "unsigned-verifier-creation");
  assert.equal(result.chainId, 4663);
  assert.equal(result.artifactManifestSha256, sha256(manifest));
  assert.equal(result.verifierCodeHash, artifact.runtimeCodeHash);
  assert.equal(result.predictedVerifier, getContractAddress({ from: sender, nonce: 17n }));
  assert.equal(result.creationDataHash, keccak256(artifact.bytecode));
  assert.equal(result.transaction.data, artifact.bytecode);
  assert.equal(result.funded, true);
  assert.equal(estimates.length, 1);
});

test("missing, duplicate, malformed and out-of-range inputs fail before any RPC call", () => {
  for (const field of ["sender", "verifier", "verifier-code-hash", "guardian", "cap-units"]) {
    assert.throws(() => parseUsdgPlanArgs(args({ [field]: undefined })));
    assert.throws(() => parseUsdgPlanArgs([...args(), "--" + field, "1"]));
  }
  for (const field of ["sender", "guardian", "verifier"]) {
    for (const value of [zeroAddress, "0x", "not-an-address"]) {
      assert.throws(() => parseUsdgPlanArgs(args({ [field]: value })));
    }
  }
  for (const hash of [zeroHash, "1234", "0x01"]) {
    assert.throws(() => parseUsdgPlanArgs(args({ "verifier-code-hash": hash })));
  }
  for (const cap of ["0", "-1", "01", "1.5", "1e8", "0x1", String(maxUint256 + 1n)]) {
    assert.throws(() => parseUsdgPlanArgs(args({ "cap-units": cap })));
  }
  assert.equal(parseUsdgPlanArgs(args({ "cap-units": String(maxUint256) })).capUnits, maxUint256);
  assert.throws(() => parseUsdgPlanArgs([...args(), "--broadcast"]));
});

test("rejects the wrong chain, paused token and absent or unexpected verifier before estimating deployment", async () => {
  const invalid = [
    [{ chain: 46630 }, {}, /chain ID/],
    [{ paused: true }, {}, /paused/],
    [{ verifierCode: "0x" }, {}, /verifier runtime/],
    [{ verifierCode: "0xcafe" }, {}, /verifier runtime/],
    [{}, { verifier: token }, /token cannot serve/],
  ];
  for (const [state, fields, message] of invalid) {
    const { client, estimates } = fixture(state);
    await assert.rejects(planUsdgVault(client, args(fields)), message);
    assert.equal(estimates.length, 0);
  }
  const predictedVault = getContractAddress({ from: sender, nonce: 17n });
  await assert.rejects(planUsdgVault(fixture().client, args({ guardian: predictedVault })), /own guardian/);
});

test("the CLI withholds private provider configuration on errors", () => {
  const entry = new URL("../scripts/robinhood-usdg-plan.ts", import.meta.url);
  const result = spawnSync(process.execPath, ["--import", "tsx", entry.pathname, ...args()], {
    env: { ...process.env, ZENO_ROBINHOOD_RPC_URL: "https://example.invalid:private-provider-sentinel" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unable to prepare an unsigned USDG deployment/);
  assert.doesNotMatch(result.stderr, /private-provider-sentinel|example\.invalid/);
});
