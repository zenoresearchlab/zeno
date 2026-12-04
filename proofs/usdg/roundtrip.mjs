import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { concatHex, keccak256, sliceHex, stringToHex, toHex, zeroHash } from "viem";
import { solidityCompiler } from "../../scripts/solidity-compiler.mjs";
import { startRobinhoodEvm } from "../../tests/robinhood-evm.mjs";
import { compileVerifier } from "./compile-verifier.mjs";
import { encodeVaultProof, statementHash } from "./encoding.mjs";
import { proveHolderTransition } from "./holder.mjs";
import { amountRef, balanceRef, randomSalt } from "./openings.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const tokenAddress = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const principal = 10_000_003n;
const payment = 2_000_001n;
const cap = 2n * principal;
const scalarField = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const nonce = (label) => keccak256(stringToHex(label));

function tokenFixture() {
  const file = "tests/fixtures/RobinhoodUsdGVaultFixtures.sol";
  const output = execFileSync(solidityCompiler(), [
    "--optimize", "--evm-version", "paris", "--combined-json", "abi,bin-runtime", file,
  ], { cwd: root, encoding: "utf8" });
  const artifact = JSON.parse(output).contracts[file + ":LocalUsdGTokenFixture"];
  return { address: tokenAddress, abi: artifact.abi, runtime: "0x" + artifact["bin-runtime"] };
}

function publicTransition(kind, owner, label, amount, previousOwner, nextOwner) {
  return { kind, owner, recipient: owner, nonce: nonce(label), publicAmount: amount,
    amountCommitment: zeroHash, previousOwner, nextOwner, previousRecipient: zeroHash, nextRecipient: zeroHash };
}

async function roundtrip(dir) {
  const compiled = await compileVerifier(dir);
  const { RobinhoodUsdGVerificationVault: vaultArtifact } = JSON.parse(readFileSync(
    new URL("../../lib/contracts/robinhood-usdg-vault.json", import.meta.url), "utf8",
  ));
  const token = tokenFixture();
  const evm = await startRobinhoodEvm();
  const [guardian, alice, bob] = evm.accounts;
  const read = (c, functionName, args = []) => evm.client.readContract({ abi: c.abi, address: c.address, functionName, args });
  async function receipt(hash) {
    const tx = await evm.client.waitForTransactionReceipt({ hash });
    assert.equal(tx.status, "success");
    return tx;
  }
  async function deploy(artifact, args = []) {
    const tx = await receipt(await evm.wallet.deployContract({
      account: guardian, chain: null, abi: artifact.abi, bytecode: artifact.bytecode, args,
    }));
    assert.ok(tx.contractAddress);
    return { abi: artifact.abi, address: tx.contractAddress };
  }
  async function write(account, c, functionName, args) {
    return receipt(await evm.wallet.writeContract({ account, chain: null, address: c.address, abi: c.abi, functionName, args }));
  }
  async function rejectsExecute(vault, t, proof, reason) {
    await assert.rejects(evm.client.simulateContract({ ...vault, account: t.owner, functionName: "execute", args: [t, proof] }),
      (e) => e.walk?.((cause) => cause.name === "ContractFunctionRevertedError")?.data?.errorName === reason,
      "Expected vault.execute to reject with " + reason);
  }
  try {
    await evm.client.request({ method: "anvil_setCode", params: [token.address, token.runtime] });
    const verifier = await deploy(compiled);
    assert.equal(keccak256(await evm.client.getCode({ address: verifier.address })), compiled.runtimeCodeHash);
    const args = [verifier.address, compiled.runtimeCodeHash, guardian, cap];
    const vault = await deploy(vaultArtifact, args);
    const domain = await read(vault, "domainSeparator");
    console.log("Deployed the fixed-key verifier and vault on the disposable EVM.");
    const commit = (holder, value, salt) => balanceRef({ domain, holder, value, salt });
    async function checkedStatement(t) {
      const statement = await read(vault, "statementHash", [t]);
      assert.equal(statement, statementHash(domain, t));
      return statement;
    }
    async function checkBacking(pending, settled) {
      assert.equal(await read(vault, "pendingDeposits"), pending);
      assert.equal(await read(vault, "settledBacking"), settled);
      assert.equal(await read(token, "balanceOf", [vault.address]), pending + settled);
    }
    await write(guardian, vault, "setPaused", [false]);
    await write(guardian, token, "mint", [alice, principal]);
    await write(alice, token, "approve", [vault.address, principal]);

    const shieldSalt = randomSalt();
    const shield = publicTransition(0, alice, "shield", principal, zeroHash, commit(alice, principal, shieldSalt));
    await write(alice, vault, "requestShield", [shield.nonce, principal]);
    await checkBacking(principal, 0n);
    const shieldInput = { domain, statement: await checkedStatement(shield), transition: shield, leg: 0,
      oldValue: 0n, oldSalt: 0n, newValue: principal, newSalt: shieldSalt, amount: principal };
    console.log("Deposit confirmed. Generating the holder's Shield proof.");
    // Exercise the holder's actual stdin/stdout interface with a separate process.
    const shieldResult = JSON.parse(execFileSync(process.execPath, ["proofs/usdg/holder.mjs", dir], {
      cwd: root, encoding: "utf8", timeout: 180_000,
      input: JSON.stringify(shieldInput, (_, value) => typeof value === "bigint" ? value.toString() : value),
    }));
    const shieldProof = encodeVaultProof(shield, [shieldResult]);
    await rejectsExecute(vault, { ...shield, nextOwner: commit(alice, principal, randomSalt()) }, shieldProof, "InvalidProof");
    // 10 static transition words, then the array. Set the nextOwner field in both
    // the outer call and its payload to a non-canonical scalar representation.
    const invalidRef = toHex(scalarField + BigInt(shield.nextOwner), { size: 32 });
    const noncanonical = concatHex([sliceHex(shieldProof, 0, 7 * 32), invalidRef, sliceHex(shieldProof, 8 * 32)]);
    await rejectsExecute(vault, { ...shield, nextOwner: invalidRef }, noncanonical, "InvalidProof");
    await write(alice, vault, "execute", [shield, shieldProof]);
    await checkBacking(0n, principal);
    assert.equal(await read(vault, "balanceRef", [alice]), shield.nextOwner);
    console.log("Shield verified, including rejection of changed and noncanonical commitments.");

    const other = await deploy(vaultArtifact, args);
    assert.notEqual(await read(other, "domainSeparator"), domain);
    await write(guardian, other, "setPaused", [false]);
    await write(guardian, token, "mint", [alice, principal]);
    await write(alice, token, "approve", [other.address, principal]);
    await write(alice, other, "requestShield", [shield.nonce, principal]);
    await rejectsExecute(other, shield, shieldProof, "InvalidProof");
    await write(alice, other, "cancelShield", [await read(other, "requestId", [shield])]);
    console.log("The second vault rejected a valid proof from the first vault.");

    const ownerSalt = randomSalt(), recipientSalt = randomSalt(), amountSalt = randomSalt();
    const spendNonce = nonce("transfer");
    const balance = principal - payment;
    const transfer = { kind: 1, owner: alice, recipient: bob, nonce: spendNonce, publicAmount: 0n,
      amountCommitment: amountRef({ domain, sender: alice, recipient: bob, nonce: spendNonce, value: payment, salt: amountSalt }),
      previousOwner: shield.nextOwner, nextOwner: commit(alice, balance, ownerSalt),
      previousRecipient: zeroHash, nextRecipient: commit(bob, payment, recipientSalt) };
    const statement = await checkedStatement(transfer);
    const shared = { domain, transition: transfer, statement, amount: payment, amountSalt };
    const debit = await proveHolderTransition(dir, { ...shared, leg: 1,
      oldValue: principal, oldSalt: shieldSalt, newValue: balance, newSalt: ownerSalt });
    const credit = await proveHolderTransition(dir, { ...shared, leg: 2,
      oldValue: 0n, oldSalt: 0n, newValue: payment, newSalt: recipientSalt });
    const transferProof = encodeVaultProof(transfer, [debit, credit]);
    await rejectsExecute(vault, transfer, transferProof, "IncomingApprovalRequired");
    await write(bob, vault, "setIncomingApproval", [statement, true]);
    // Bypass the off-chain encoder to exercise the on-chain checks for bad payloads.
    const header = sliceHex(transferProof, 0, 12 * 32);
    const debitLeg = sliceHex(transferProof, 12 * 32, 21 * 32);
    const creditLeg = sliceHex(transferProof, 21 * 32);
    const swapped = concatHex([header, creditLeg, debitLeg]);
    const missing = concatHex([sliceHex(header, 0, 11 * 32), toHex(1n, { size: 32 }), debitLeg]);
    const corruptTag = toHex(BigInt(credit.publicSignals[0]) ^ 1n, { size: 32 });
    const corrupt = concatHex([sliceHex(transferProof, 0, 29 * 32), corruptTag]);
    // Replace the credit's G1 A point with (1, 1), outside the curve y² = x³ + 3.
    const one = toHex(1n, { size: 32 });
    const invalidPoint = concatHex([sliceHex(transferProof, 0, 21 * 32), one, one, sliceHex(transferProof, 23 * 32)]);
    for (const malformed of [swapped, missing, corrupt, invalidPoint]) {
      await rejectsExecute(vault, transfer, malformed, "InvalidProof");
    }
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), true);
    await write(alice, vault, "execute", [transfer, transferProof]);
    await rejectsExecute(vault, transfer, transferProof, "InvalidBalance");
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), false);
    assert.equal(await read(vault, "balanceRef", [alice]), transfer.nextOwner);
    assert.equal(await read(vault, "balanceRef", [bob]), transfer.nextRecipient);
    await checkBacking(0n, principal);
    console.log("Transfer verified with independent debit and credit proofs and recipient consent.");

    await write(guardian, vault, "setPaused", [true]);
    async function redeem(holder, amount, oldSalt, previous, label) {
      const newSalt = randomSalt();
      const t = publicTransition(2, holder, label, amount, previous, commit(holder, 0n, newSalt));
      const leg = await proveHolderTransition(dir, { domain, transition: t, statement: await checkedStatement(t),
        leg: 3, oldValue: amount, oldSalt, newValue: 0n, newSalt, amount });
      const packed = encodeVaultProof(t, [leg]);
      const before = await read(token, "balanceOf", [holder]);
      await write(holder, vault, "execute", [t, packed]);
      assert.equal(await read(token, "balanceOf", [holder]), before + amount);
      assert.equal(await read(vault, "balanceRef", [holder]), t.nextOwner);
    }
    await redeem(bob, payment, recipientSalt, transfer.nextRecipient, "recipient exit");
    await checkBacking(0n, balance);
    await redeem(alice, balance, ownerSalt, transfer.nextOwner, "sender exit");
    await checkBacking(0n, 0n);
    console.log("Both holders redeemed during a pause. Pending deposits, settled backing and vault tokens are all zero.");
  } finally {
    evm.stop();
  }
}

if (process.argv.length !== 3) {
  console.error("Usage: node proofs/usdg/roundtrip.mjs ARTIFACT_DIRECTORY");
  process.exitCode = 1;
} else {
  await roundtrip(resolve(process.argv[2]));
}
