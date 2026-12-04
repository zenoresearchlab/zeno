import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { encodeAbiParameters, encodeDeployData, hashDomain, hashTypedData, keccak256, parseAbiParameters, stringToHex, zeroHash } from "viem";
import { startRobinhoodEvm } from "./robinhood-evm.mjs";

const usdG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const cap = 20_000_000n;
const principal = 10_000_003n; // Includes three base units to catch six-decimal rounding.
const proof = "0x0102030405";
const digest = (text) => keccak256(stringToHex(text));

function compile() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const locations = [process.env.SVM_HOME, join(homedir(), ".svm"),
    join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "svm"),
    join(homedir(), "Library", "Application Support", "svm")];
  const installed = locations.filter(Boolean).map(dir => join(dir, "0.8.28", "solc-0.8.28")).find(existsSync);
  const compiler = process.env.SOLC || installed || "solc";
  assert.match(execFileSync(compiler, ["--version"], { encoding: "utf8" }), /0\.8\.28\+commit\.7893614a/);
  const sources = ["contracts/RobinhoodUsdGVerificationVault.sol", "tests/fixtures/RobinhoodUsdGVaultFixtures.sol"];
  const { contracts } = JSON.parse(execFileSync(compiler, [
    "--optimize", "--evm-version", "paris", "--combined-json", "abi,bin,bin-runtime", ...sources,
  ], { cwd: root, encoding: "utf8" }));
  return Object.fromEntries(Object.entries(contracts).map(([key, value]) => [key.split(":").pop(), {
    abi: value.abi, bytecode: "0x" + value.bin, runtime: "0x" + value["bin-runtime"],
  }]));
}

const domainFields = parseAbiParameters("string name, string version, uint256 chainId, address verifyingContract, bytes32 salt");
const requestFields = parseAbiParameters("uint8 kind, address owner, address recipient, bytes32 nonce, uint256 publicAmount, bytes32 amountCommitment");
const stateFields = parseAbiParameters("bytes32 requestId, bytes32 previousOwner, bytes32 nextOwner, bytes32 previousRecipient, bytes32 nextRecipient");

function expectedDigests(domain, t) {
  const requestId = hashTypedData({ domain, types: { Request: requestFields }, primaryType: "Request", message: t });
  const statement = hashTypedData({
    domain, types: { Transition: stateFields }, primaryType: "Transition", message: { ...t, requestId },
  });
  return { requestId, statement };
}

function transition(owner, label, overrides = {}) {
  return {
    kind: 0, owner, recipient: owner, nonce: digest(label), publicAmount: principal,
    amountCommitment: zeroHash, previousOwner: zeroHash, nextOwner: digest(label + "/owner"),
    previousRecipient: zeroHash, nextRecipient: zeroHash, ...overrides,
  };
}

describe("USDG verification vault on a disposable, unforked EVM", () => {
  let artifacts, evm, token, verifier, vault, verifierCodeHash, domain;
  let guardian, alice, bob, third, snapshot;
  async function deploy(node, artifact, args = []) {
    const hash = await node.wallet.deployContract({
      account: node.accounts[0], chain: null, abi: artifact.abi, bytecode: artifact.bytecode, args,
    });
    const receipt = await node.client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    assert.ok(receipt.contractAddress);
    return { abi: artifact.abi, address: receipt.contractAddress };
  }

  before(async () => {
    artifacts = compile();
    const release = JSON.parse(readFileSync(new URL("../lib/contracts/robinhood-usdg-vault.json", import.meta.url), "utf8"));
    assert.deepEqual(release, { RobinhoodUsdGVerificationVault: artifacts.RobinhoodUsdGVerificationVault },
      "The unsigned planner must use exactly the vault ABI and bytecode exercised by this suite");
    evm = await startRobinhoodEvm(4663);
    [guardian, alice, bob, third] = evm.accounts;
    token = { address: usdG, abi: artifacts.LocalUsdGTokenFixture.abi };
    await evm.client.request({ method: "anvil_setCode", params: [usdG, artifacts.LocalUsdGTokenFixture.runtime] });
    verifier = await deploy(evm, artifacts.LocalExpectedStatementFixture);
    verifierCodeHash = keccak256(await evm.client.getCode({ address: verifier.address }));
    vault = await deploy(evm, artifacts.RobinhoodUsdGVerificationVault, [verifier.address, verifierCodeHash, guardian, cap]);
    const salt = keccak256(encodeAbiParameters(parseAbiParameters("address, address, bytes32, uint256"),
      [usdG, verifier.address, verifierCodeHash, cap]));
    domain = { name: "ZENO Robinhood USDG Vault", version: "1", chainId: 4663,
      verifyingContract: vault.address, salt };
    await write(guardian, token, "mint", [alice, cap * 2n]);
    await write(alice, token, "approve", [vault.address, cap * 2n]);
  });
  after(() => evm?.stop());
  beforeEach(async () => { snapshot = await evm.client.request({ method: "evm_snapshot" }); });
  afterEach(async () => { assert.equal(await evm.client.request({ method: "evm_revert", params: [snapshot] }), true); });

  function read(contract, functionName, args = []) {
    return evm.client.readContract({ ...contract, functionName, args });
  }
  async function write(account, contract, functionName, args) {
    const hash = await evm.wallet.writeContract({ ...contract, functionName, args, account, chain: null });
    assert.equal((await evm.client.waitForTransactionReceipt({ hash })).status, "success");
  }
  async function reject(account, contract, functionName, args, expectedError) {
    const simulation = evm.client.simulateContract({ ...contract, functionName, args, account });
    await assert.rejects(simulation, error => {
      const revert = error.walk?.(cause => cause.name === "ContractFunctionRevertedError");
      return revert?.data?.errorName === expectedError;
    }, `${functionName} should reject with ${expectedError}`);
  }
  async function reserve(t) {
    const args = [t.nonce, t.publicAmount];
    const { result } = await evm.client.simulateContract({ ...vault, functionName: "requestShield", args, account: t.owner });
    assert.equal(result, expectedDigests(domain, t).requestId);
    assert.equal(result, await read(vault, "requestId", [t]));
    await write(t.owner, vault, "requestShield", args);
    return result;
  }
  async function authorize(t) {
    const { statement } = expectedDigests(domain, t);
    assert.equal(await read(vault, "statementHash", [t]), statement);
    await write(guardian, verifier, "expect", [statement, proof]);
    return statement;
  }
  async function settle(t) {
    await authorize(t);
    await write(t.owner, vault, "execute", [t, proof]);
  }
  async function approveIncoming(t) {
    const { statement } = expectedDigests(domain, t);
    await write(t.recipient, vault, "setIncomingApproval", [statement, true]);
  }
  async function accounting(pending, settled, reserve = pending + settled) {
    assert.equal(await read(vault, "pendingDeposits"), pending);
    assert.equal(await read(vault, "settledBacking"), settled);
    assert.equal(await read(token, "balanceOf", [vault.address]), reserve);
  }

  it("binds the accepted EIP-712 statement to the vault, network, request and state", async () => {
    const t = transition(alice, "domain");
    const primary = expectedDigests(domain, t);
    assert.equal(await read(vault, "domainSeparator"), hashDomain({ domain, types: { EIP712Domain: domainFields } }));
    await write(guardian, verifier, "expect", [primary.statement, proof]);
    const other = await deploy(evm, artifacts.RobinhoodUsdGVerificationVault, [verifier.address, verifierCodeHash, guardian, cap]);
    const otherDomain = { ...domain, verifyingContract: other.address };
    assert.notEqual(await read(other, "domainSeparator"), await read(vault, "domainSeparator"));
    assert.equal(await read(other, "statementHash", [t]), expectedDigests(otherDomain, t).statement);
    assert.notEqual(await read(other, "requestId", [t]), primary.requestId);
    await write(guardian, other, "setPaused", [false]);
    await write(alice, token, "approve", [other.address, principal]);
    await write(alice, other, "requestShield", [t.nonce, principal]);
    await reject(alice, other, "execute", [t, proof], "InvalidProof");
    assert.notEqual(expectedDigests({ ...domain, chainId: 46630 }, t).statement, primary.statement);
    const revised = { ...t, nextOwner: digest("revised") };
    assert.equal(await read(vault, "requestId", [revised]), primary.requestId);
    assert.notEqual(await read(vault, "statementHash", [revised]), primary.statement);
  });

  it("starts paused and restricts admission controls to the guardian", async () => {
    const shield = transition(alice, "new");
    assert.equal(await read(vault, "paused"), true);
    assert.equal(await read(vault, "exposureCap"), cap);
    await reject(alice, vault, "setPaused", [false], "Unauthorized");
    await reject(alice, vault, "requestShield", [shield.nonce, shield.publicAmount], "AdmissionsPaused");
    await write(guardian, vault, "setPaused", [false]);
    assert.equal(await read(vault, "paused"), false);
    await reserve(shield);
    await accounting(principal, 0n);
  });

  it("reserves capacity for pending deposits and lets only their owner recover them while paused", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const full = transition(alice, "full", { publicAmount: cap });
    const id = await reserve(full);
    await reject(alice, vault, "requestShield", [digest("over cap"), 1n], "CapacityExceeded");
    await write(guardian, vault, "setPaused", [true]);
    await reject(bob, vault, "cancelShield", [id], "Unauthorized");
    await write(alice, vault, "cancelShield", [id]);
    await accounting(0n, 0n);
    assert.equal(await read(token, "balanceOf", [alice]), cap * 2n);
    await reject(alice, vault, "cancelShield", [id], "MissingDeposit");
    await write(guardian, vault, "setPaused", [false]);
    await reject(alice, vault, "requestShield", [full.nonce, full.publicAmount], "NonceUsed");
    await reserve(transition(alice, "fresh full", { publicAmount: cap }));
  });

  it("keeps unsolicited tokens outside issuance and caps settled plus pending units", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const initial = transition(alice, "cap settled");
    await reserve(initial);
    await settle(initial);
    const surplus = 7n;
    await write(alice, token, "transfer", [vault.address, surplus]);
    await accounting(0n, principal, principal + surplus);
    const rest = cap - principal;
    const id = await reserve(transition(alice, "cap pending", { publicAmount: rest }));
    await accounting(rest, principal, cap + surplus);
    await reject(alice, vault, "requestShield", [digest("one too many"), 1n], "CapacityExceeded");
    const tooMuch = transition(alice, "not issued", { kind: 2, publicAmount: principal + 1n, previousOwner: initial.nextOwner });
    await authorize(tooMuch);
    await reject(alice, vault, "execute", [tooMuch, proof], "InsufficientReserves");
    await write(alice, vault, "cancelShield", [id]);
    await accounting(0n, principal, principal + surplus);
  });

  it("settles owner-authorized Shield, confidential Transfer and Unshield with exact public balances", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const shield = transition(alice, "shield");
    await reserve(shield);
    await accounting(principal, 0n);
    await write(guardian, vault, "setPaused", [true]);
    await settle(shield); // Complete an already escrowed deposit during a pause.
    assert.equal(await read(vault, "balanceRef", [alice]), shield.nextOwner);
    await accounting(0n, principal);
    const send = transition(alice, "transfer", { kind: 1, recipient: bob, publicAmount: 0n,
      amountCommitment: digest("private transfer"), previousOwner: shield.nextOwner, nextRecipient: digest("bob credit") });
    await authorize(send);
    await approveIncoming(send);
    await reject(alice, vault, "execute", [send, proof], "AdmissionsPaused");
    await write(guardian, vault, "setPaused", [false]);
    await reject(guardian, vault, "execute", [send, proof], "Unauthorized");
    await write(alice, vault, "execute", [send, proof]);
    await accounting(0n, principal);
    assert.equal(await read(vault, "balanceRef", [alice]), send.nextOwner);
    assert.equal(await read(vault, "balanceRef", [bob]), send.nextRecipient);
    await reject(alice, vault, "execute", [send, proof], "InvalidBalance");
    await write(guardian, vault, "setPaused", [true]);
    const first = 3_000_001n;
    const redeem = transition(bob, "redeem", { kind: 2, publicAmount: first, previousOwner: send.nextRecipient });
    await settle(redeem);
    await accounting(0n, principal - first);
    assert.equal(await read(token, "balanceOf", [bob]), first);
    assert.equal(await read(vault, "balanceRef", [bob]), redeem.nextOwner);
    await reject(bob, vault, "execute", [redeem, proof], "NonceUsed");
    const final = transition(alice, "remaining", { kind: 2, publicAmount: principal - first, previousOwner: send.nextOwner });
    await settle(final);
    await accounting(0n, 0n);
    assert.equal(await read(token, "balanceOf", [alice]), cap * 2n - first);
  });

  it("requires the recipient's live approval for this exact transfer and consumes it only on success", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const shield = transition(alice, "consent shield");
    await reserve(shield);
    await settle(shield);
    const send = transition(alice, "consent transfer", { kind: 1, publicAmount: 0n, recipient: bob,
      amountCommitment: digest("consented amount"), previousOwner: shield.nextOwner, nextRecipient: digest("consented state") });
    const statement = await authorize(send);
    const different = { ...send, nextRecipient: digest("other incoming balance") };
    const otherStatement = expectedDigests(domain, different).statement;

    await reject(alice, vault, "execute", [send, proof], "IncomingApprovalRequired");
    await write(third, vault, "setIncomingApproval", [statement, true]);
    await reject(alice, vault, "execute", [send, proof], "IncomingApprovalRequired");
    await approveIncoming(different);
    await reject(alice, vault, "execute", [send, proof], "IncomingApprovalRequired");
    await approveIncoming(send);
    await write(bob, vault, "setIncomingApproval", [statement, false]);
    await reject(alice, vault, "execute", [send, proof], "IncomingApprovalRequired");
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), false);

    await approveIncoming(send);
    await reject(alice, vault, "execute", [send, "0xcafe"], "InvalidProof");
    // Mine the rejected attempt on the disposable chain and then read its persisted authorization.
    const failedTx = await evm.wallet.writeContract({ ...vault, account: alice, chain: null,
      functionName: "execute", args: [send, "0xcafe"], gas: 500_000n });
    assert.equal((await evm.client.waitForTransactionReceipt({ hash: failedTx })).status, "reverted");
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), true);
    await write(alice, vault, "execute", [send, proof]);
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), false);
    assert.equal(await read(vault, "incomingApproval", [bob, otherStatement]), true);
    assert.equal(await read(vault, "incomingApproval", [third, statement]), true);
    assert.equal(await read(vault, "balanceRef", [bob]), send.nextRecipient);
    await accounting(0n, principal);
  });

  it("requires the matching statement, nonempty proof and authorizing holder", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const shield = transition(alice, "bound");
    await reserve(shield);
    await reject(alice, vault, "execute", [shield, proof], "InvalidProof"); // Verifier has no accepted statement.
    const statement = await authorize(shield);
    await reject(bob, vault, "execute", [shield, proof], "Unauthorized");
    await write(guardian, verifier, "expect", [statement, "0x"]);
    assert.equal(await read(verifier, "verifyTransition", [statement, "0x"]), true);
    await reject(alice, vault, "execute", [shield, "0x"], "InvalidProof");
    await authorize(shield);
    await reject(alice, vault, "execute", [shield, "0xcafe"], "InvalidProof");
    const changed = { ...shield, nextOwner: digest("another output") };
    assert.notEqual(await read(vault, "statementHash", [changed]), statement);
    await reject(alice, vault, "execute", [changed, proof], "InvalidProof");
    await accounting(principal, 0n);
    assert.equal(await read(vault, "balanceRef", [alice]), zeroHash);
    await write(alice, vault, "execute", [shield, proof]);
    await accounting(0n, principal);
  });

  it("rejects stale state, reused commitments and a previously used holder nonce", async () => {
    await write(guardian, vault, "setPaused", [false]);
    const shield = transition(alice, "original");
    await reserve(shield);
    await settle(shield);
    const valid = transition(alice, "next", { kind: 1, publicAmount: 0n, recipient: bob,
      amountCommitment: digest("first amount"), previousOwner: shield.nextOwner, nextRecipient: digest("first recipient") });
    for (const [change, reason] of [
      [{ previousOwner: zeroHash }, "InvalidBalance"],
      [{ previousRecipient: digest("wrong current") }, "InvalidBalance"],
      [{ nonce: shield.nonce }, "NonceUsed"],
    ]) {
      const stale = { ...valid, ...change };
      await authorize(stale); // The vault must independently check previous local state and nonce.
      await approveIncoming(stale);
      await reject(alice, vault, "execute", [stale, proof], reason);
    }
    await approveIncoming(valid);
    await settle(valid);
    const rollback = { ...valid, nonce: digest("later"), previousOwner: valid.nextOwner, nextOwner: shield.nextOwner,
      previousRecipient: valid.nextRecipient, nextRecipient: digest("second recipient") };
    await authorize(rollback);
    await approveIncoming(rollback);
    await reject(alice, vault, "execute", [rollback, proof], "InvalidBalance");
    assert.equal(await read(vault, "balanceRef", [alice]), valid.nextOwner);
    assert.equal(await read(vault, "balanceRef", [bob]), valid.nextRecipient);
    await accounting(0n, principal);
  });

  it("rejects token deliveries that differ by a single base unit on deposit or redemption", async () => {
    await write(guardian, vault, "setPaused", [false]);
    await write(guardian, token, "setShortDelivery", [true]);
    const shield = transition(alice, "exact credit");
    await reject(alice, vault, "requestShield", [shield.nonce, principal], "InvalidTokenTransfer");
    await accounting(0n, 0n);
    await write(guardian, token, "setShortDelivery", [false]);
    await reserve(shield);
    await settle(shield);
    const redeem = transition(alice, "exact release", { kind: 2, previousOwner: shield.nextOwner });
    await authorize(redeem);
    await write(guardian, token, "setShortDelivery", [true]);
    await reject(alice, vault, "execute", [redeem, proof], "InvalidTokenTransfer");
    await accounting(0n, principal);
    await write(guardian, token, "setShortDelivery", [false]);
    await write(alice, vault, "execute", [redeem, proof]);
    await accounting(0n, 0n);
  });

  it("pins the verifier's deployed code and rejects the testnet domain with an otherwise valid installation", async () => {
    const definition = artifacts.RobinhoodUsdGVerificationVault;
    async function rejectInstall(node, args) {
      const data = encodeDeployData({ abi: definition.abi, bytecode: definition.bytecode, args });
      await assert.rejects(node.client.estimateGas({ data, account: node.accounts[0] }), /revert/i);
    }
    await rejectInstall(evm, [third, verifierCodeHash, guardian, cap]);
    await rejectInstall(evm, [verifier.address, digest("wrong verifier build"), guardian, cap]);
    const other = await startRobinhoodEvm(46630);
    try {
      await other.client.request({ method: "anvil_setCode", params: [usdG, artifacts.LocalUsdGTokenFixture.runtime] });
      const check = await deploy(other, artifacts.LocalExpectedStatementFixture);
      const code = await other.client.getCode({ address: check.address });
      await rejectInstall(other, [check.address, keccak256(code), other.accounts[0], cap]);
    } finally {
      other.stop();
    }
  });
});
