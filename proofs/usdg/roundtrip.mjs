import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { concatHex, keccak256, sliceHex, stringToHex, toHex } from "viem";
import { solidityCompiler } from "../../scripts/solidity-compiler.mjs";
import { startRobinhoodEvm } from "../../tests/robinhood-evm.mjs";
import { browserWallet } from "../../tests/usdg-wallet-fixture.mjs";
import { compileVerifier } from "./compile-verifier.mjs";
import { encodeVaultProof, statementHash } from "./encoding.mjs";
import { balanceRef, randomSalt } from "./openings.mjs";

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

async function roundtrip(dir) {
  const compiled = await compileVerifier(dir);
  const { RobinhoodUsdGVerificationVault: vaultArtifact } = JSON.parse(readFileSync(
    new URL("../../lib/contracts/robinhood-usdg-vault.json", import.meta.url), "utf8",
  ));
  const token = tokenFixture();
  const evm = await startRobinhoodEvm();
  const [guardian, alice, bob] = evm.accounts;
  let app;
  const scratch = mkdtempSync(join(tmpdir(), "zeno-holder-roundtrip-"));
  const path = (...parts) => join(scratch, ...parts);
  const json = (...parts) => JSON.parse(readFileSync(path(...parts), "utf8"));
  const manifest = readFileSync(join(dir, "manifest.json"));
  const development = JSON.parse(manifest).profile === "development-only";
  const pin = createHash("sha256").update(manifest).digest("hex");
  const run = (command, options, input = "", dev = development) => execFileSync(process.execPath, [
    "proofs/usdg/companion.mjs", command, ...(dev ? ["--development"] : []), ...Object.entries(options).flatMap(([key, value]) => ["--" + key, value]),
  ], { cwd: root, input, encoding: "utf8", timeout: 180_000, stdio: ["pipe", "pipe", "pipe"] });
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
    app = await browserWallet(evm, token, vault, verifier, domain);
    console.log("Deployed the fixed-key verifier and vault on the disposable EVM.");
    async function context(holder) {
      const file = path(holder + ".json");
      writeFileSync(file, JSON.stringify({ version: 1, chainId: 4663, vault: vault.address, domain,
        ...(development ? {} : { artifactManifestSha256: pin }), holder, balanceRef: await read(vault, "balanceRef", [holder]) }));
      return file;
    }
    function bundle(name) {
      const packet = json(name, "execute.json");
      assert.deepEqual(Object.keys(packet).sort(), ["version", "chainId", "vault", "transition", "proof"].sort());
      assert.equal(packet.chainId, 4663);
      assert.equal(packet.vault.toLowerCase(), vault.address.toLowerCase());
      assert.equal(statSync(path(name, "recovery.private.json")).mode & 0o777, 0o600);
      return packet;
    }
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
    const shieldNonce = nonce("shield");
    const refund = await app.deposit(alice, nonce("refundable"), principal);
    await app.refund(alice, refund);
    assert.equal((await app.account(alice)).balance, principal);
    await app.deposit(alice, shieldNonce, principal);
    await checkBacking(principal, 0n);
    const shieldOptions = { context: await context(alice), artifacts: dir,
      nonce: shieldNonce, amount: "10.000003", out: path("shield") };
    const actualContext = JSON.parse(readFileSync(shieldOptions.context, "utf8"));
    const wrongPin = path("wrong-pin.json");
    writeFileSync(wrongPin, JSON.stringify({ ...actualContext, artifactManifestSha256: "0".repeat(64) }));
    assert.throws(() => run("shield", { ...shieldOptions, context: wrongPin }, "", false), /differs from the pinned release/);
    assert.throws(() => run("shield", { ...shieldOptions, context: wrongPin }, "", true), /cannot override a pinned release/);
    if (development) {
      writeFileSync(wrongPin, JSON.stringify({ ...actualContext, artifactManifestSha256: pin }));
      assert.throws(() => run("shield", { ...shieldOptions, context: wrongPin }, "", false), /Invalid ceremony profile/);
      assert.throws(() => run("shield", shieldOptions, "", false), /manifest SHA-256 in the App context/);
    }
    const changedArtifacts = mkdtempSync(path("changed-"));
    writeFileSync(join(changedArtifacts, "manifest.json"), manifest);
    writeFileSync(join(changedArtifacts, "transition.wasm"), "different bytes");
    assert.throws(() => run("shield", { ...shieldOptions, artifacts: changedArtifacts }), /differs from the verified manifest/);
    run("shield", shieldOptions);
    assert.throws(() => run("shield", shieldOptions), /Output already exists/);
    const { transition: shield, proof: shieldProof } = bundle("shield");
    const shieldRecovery = json("shield", "recovery.private.json");
    const shieldRecoveryPath = path("shield", "recovery.private.json");
    assert.equal(shieldRecovery.statement, await checkedStatement(shield));
    assert.equal(run("balance", { context: await context(alice), recovery: shieldRecoveryPath }).trim(), "0 USDG");

    // Keep the low-level holder stdin/stdout entry point covered as well.
    const shieldInput = { domain, statement: shieldRecovery.statement, transition: shield, leg: 0,
      oldValue: "0", oldSalt: "0", newValue: principal.toString(), newSalt: shieldRecovery.next.salt, amount: principal.toString() };
    const shieldResult = JSON.parse(execFileSync(process.execPath, ["proofs/usdg/holder.mjs", dir], {
      cwd: root, encoding: "utf8", timeout: 180_000, input: JSON.stringify(shieldInput),
    }));
    assert.match(encodeVaultProof(shield, [shieldResult]), /^0x[0-9a-f]+$/);
    await rejectsExecute(vault, { ...shield, nextOwner: commit(alice, principal, randomSalt()) }, shieldProof, "InvalidProof");
    // 10 static transition words, then the array. Set the nextOwner field in both
    // the outer call and its payload to a non-canonical scalar representation.
    const invalidRef = toHex(scalarField + BigInt(shield.nextOwner), { size: 32 });
    const noncanonical = concatHex([sliceHex(shieldProof, 0, 7 * 32), invalidRef, sliceHex(shieldProof, 8 * 32)]);
    await rejectsExecute(vault, { ...shield, nextOwner: invalidRef }, noncanonical, "InvalidProof");
    await app.execute(alice, bundle("shield"));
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

    const balance = principal - payment;
    const aliceContext = await context(alice);
    const bobContext = await context(bob);
    assert.equal(run("balance", { context: aliceContext, recovery: shieldRecoveryPath }).trim(), "10.000003 USDG");
    // Existing openings remain valid if the same vault republishes its artifact manifest.
    const earlierBackup = path("previous-release.private.json");
    writeFileSync(earlierBackup, JSON.stringify({ ...shieldRecovery, artifactManifestSha256: "ab".repeat(32) }), { mode: 0o600 });
    assert.equal(run("balance", { context: aliceContext, recovery: earlierBackup }).trim(), "10.000003 USDG");
    assert.throws(() => run("balance", { context: bobContext, recovery: shieldRecoveryPath }), /another wallet/);
    run("offer", { context: aliceContext, recovery: shieldRecoveryPath, recipient: bob, artifacts: dir, out: path("offer") }, "2.000001");
    const accept = { context: bobContext, from: alice, offer: path("offer", "offer.private.json"), artifacts: dir, out: path("credit") };
    assert.throws(() => run("accept", accept, "2.000002"), /agreed private amount/);
    run("accept", accept, "2.000001");
    const senderRecovery = path("offer", "recovery.private.json");
    const recipientRecovery = path("credit", "recovery.private.json");
    const approve = json("credit", "approval.json");
    const response = json("credit", "response.json");
    assert.deepEqual(Object.keys(response).sort(), [...Object.keys(approve), "credit"].sort());
    assert.deepEqual(Object.keys(approve).sort(), ["version", "chainId", "vault", "transition", "statement"].sort());
    const finalize = { context: aliceContext, recovery: senderRecovery, response: path("credit", "response.json"), artifacts: dir, out: path("debit") };
    const damagedResponse = structuredClone(response);
    damagedResponse.credit.publicSignals[0] = (BigInt(damagedResponse.credit.publicSignals[0]) ^ 1n).toString();
    writeFileSync(path("damaged-response.json"), JSON.stringify(damagedResponse));
    assert.throws(() => run("finalize", { ...finalize, response: path("damaged-response.json") }), /Recipient proof does not verify/);
    run("finalize", finalize);
    const { transition: transfer, proof: transferProof } = bundle("debit");
    const { credit } = response;
    const statement = await checkedStatement(transfer);
    assert.equal(statement, approve.statement);
    assert.deepEqual(transfer, approve.transition);
    assert.equal(transfer.publicAmount, "0");
    assert.deepEqual(Object.keys(transfer).sort(), Object.keys(shield).sort());
    await rejectsExecute(vault, transfer, transferProof, "IncomingApprovalRequired");
    await app.approval(bob, approve, true);
    await app.approval(bob, approve, false);
    await app.approval(bob, approve, true);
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
    await app.execute(alice, bundle("debit"));
    await rejectsExecute(vault, transfer, transferProof, "InvalidBalance");
    assert.equal(await read(vault, "incomingApproval", [bob, statement]), false);
    assert.equal(await read(vault, "balanceRef", [alice]), transfer.nextOwner);
    assert.equal(await read(vault, "balanceRef", [bob]), transfer.nextRecipient);
    await checkBacking(0n, principal);
    console.log("Transfer verified with independent debit and credit proofs and recipient consent.");

    await write(guardian, vault, "setPaused", [true]);
    async function redeem(holder, amountText, amount, recovery, label) {
      const ctxFile = await context(holder);
      assert.equal(run("balance", { context: ctxFile, recovery }).trim(), amountText + " USDG");
      run("unshield", { context: ctxFile, recovery, artifacts: dir, amount: amountText, out: path(label) });
      const packet = bundle(label);
      const { transition } = packet;
      const before = await read(token, "balanceOf", [holder]);
      await app.execute(holder, packet);
      assert.equal(await read(token, "balanceOf", [holder]), before + amount);
      assert.equal(await read(vault, "balanceRef", [holder]), transition.nextOwner);
      assert.equal(run("balance", { context: await context(holder), recovery: path(label, "recovery.private.json") }).trim(), "0 USDG");
    }
    const afterTransfer = await context(alice);
    assert.throws(() => run("balance", { context: afterTransfer, recovery: shieldRecoveryPath }), /Neither opening/);
    await redeem(bob, "2.000001", payment, recipientRecovery, "recipient-exit");
    await checkBacking(0n, balance);
    await redeem(alice, "8.000002", balance, senderRecovery, "sender-exit");
    await checkBacking(0n, 0n);
    console.log("Both holders redeemed during a pause. Pending deposits, settled backing and vault tokens are all zero.");
  } finally {
    app?.restore();
    evm.stop();
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv.length !== 3) {
  console.error("Usage: node proofs/usdg/roundtrip.mjs ARTIFACT_DIRECTORY");
  process.exitCode = 1;
} else {
  await roundtrip(resolve(process.argv[2]));
}
