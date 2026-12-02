import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareWalletStore } from "../lib/auth/session.ts";
import { assetDb, recordCipher } from "../lib/assets/store.ts";
import { MAX_ASSET_UNITS, encryptAssetUnits } from "../lib/assets/asset-client-crypto.ts";
import {
  getAssetPublicContext,
  admitAssetAmount,
  publicAssetAmount,
  applyAssetDelta,
  revealAssetBalance,
  revealAssetAmount,
  assetCipherRef,
} from "../lib/assets/asset-crypto.ts";
import { assetSlots, hasRangeViolation } from "../lib/assets/asset-encoding.ts";

test("admission, homomorphic asset deltas, bounded settlement and scoped disclosure", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "zeno-asset-policy-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  process.env.ZENO_ASSET_KMS_DIR = join(tmp, "keys");
  process.env.ZENO_DB_PATH = join(tmp, "state.sqlite");
  const db = prepareWalletStore(assetDb());
  const alice = "0x" + "11".repeat(20),
    bob = "0x" + "22".repeat(20),
    reader = "0x" + "33".repeat(20);
  const digest = () => "0x" + randomBytes(32).toString("hex");
  const source = 31337,
    destination = 31338;
  function signedSession(owner, chain = source) {
    const token = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO wallet_sessions VALUES(?,?,?,?)").run(
      createHash("sha256").update(token).digest("hex"),
      owner,
      chain,
      Date.now() + 60_000,
    );
    return token;
  }
  const a = signedSession(alice),
    b = signedSession(bob),
    r = signedSession(reader),
    bd = signedSession(bob, destination);
  const context = await getAssetPublicContext(),
    binding = digest();
  assert.equal(context.ingressKey.d, undefined);
  assert.equal(statSync(join(tmp, "keys", "keys-v1.json")).mode & 0o777, 0o600);
  const units = 250_000_001n;
  const sealed = await encryptAssetUnits(context, units, binding);
  assert.notEqual(sealed, await encryptAssetUnits(context, units, binding));
  await assert.rejects(admitAssetAmount(digest(), sealed));
  await assert.rejects(encryptAssetUnits(context, 0n, binding));
  await assert.rejects(encryptAssetUnits(context, MAX_ASSET_UNITS + 1n, binding));
  const amount = await admitAssetAmount(binding, sealed);
  const initial = await applyAssetDelta(
    alice,
    source,
    null,
    await publicAssetAmount(1_000_000_001n, digest()),
    "credit",
  );
  assert.equal(await revealAssetBalance(a, alice, source, initial), "1000000001");
  const debit = await applyAssetDelta(alice, source, initial, amount, "debit");
  const credit = await applyAssetDelta(bob, source, null, amount, "credit");
  assert.equal(await revealAssetBalance(a, alice, source, debit), "750000000");
  assert.equal(await revealAssetBalance(b, bob, source, credit), units.toString());
  const returned = await applyAssetDelta(alice, source, debit, amount, "credit");
  assert.equal(await revealAssetBalance(a, alice, source, returned), "1000000001");
  const empty = await applyAssetDelta(bob, source, credit, amount, "debit");
  assert.equal(await revealAssetBalance(b, bob, source, empty), "0");
  const tooMuch = await publicAssetAmount(MAX_ASSET_UNITS, digest());
  await assert.rejects(applyAssetDelta(alice, source, debit, tooMuch, "debit"), /Insufficient/);
  await assert.rejects(applyAssetDelta(alice, source, debit, tooMuch, "credit"), /limit/);
  await assert.rejects(applyAssetDelta(alice, destination, initial, amount, "credit"));
  await assert.rejects(revealAssetBalance(b, alice, source, initial));
  await assert.rejects(revealAssetBalance(bd, bob, destination, credit));
  await assert.rejects(revealAssetBalance("0".repeat(64), alice, source, initial));
  await assert.rejects(
    revealAssetBalance(
      a,
      alice,
      source,
      JSON.stringify({ ...JSON.parse(debit), cipher: JSON.parse(initial).cipher }),
    ),
  );
  const ref = assetCipherRef(amount),
    id = digest();
  recordCipher(ref, amount);
  db.prepare(
    `INSERT INTO asset_operations(id,deployment,chain,kind,owner,recipient,nonce,binding,amount_ref,public_units,input_tag,status,created_at,updated_at)
    VALUES(?,?,?,'send',?,?,?,?,?,'0',?,'pending','now','now')`,
  ).run(id, digest(), source, alice, bob, digest(), binding, ref, digest());
  const disclose = (token) => revealAssetAmount(token, alice, source, amount, binding, id);
  assert.equal(await disclose(a), units.toString());
  await assert.rejects(disclose(b));
  db.prepare("UPDATE asset_operations SET status='completed' WHERE id=?").run(id);
  assert.equal(await disclose(b), units.toString());
  await assert.rejects(disclose(r));
  db.prepare("INSERT INTO asset_grants VALUES(?,?,?,?)").run(
    id,
    reader,
    "transfer amount",
    Date.now() + 60000,
  );
  assert.equal(await disclose(r), units.toString());
  db.prepare("UPDATE asset_grants SET expires_at=1").run();
  await assert.rejects(disclose(r));
  async function coldPolicy(keyDir, command) {
    const child = fork("scripts/asset-kms.ts", [], {
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { ...process.env, ZENO_ASSET_KMS_DIR: keyDir },
    });
    try {
      const response = once(child, "message");
      child.send({ id: 1, command });
      return (await response)[0];
    } finally {
      child.disconnect();
    }
  }
  const restored = await coldPolicy(process.env.ZENO_ASSET_KMS_DIR, {
    action: "balance",
    token: a,
    owner: alice,
    chain: source,
    balance: debit,
  });
  assert.equal(restored.data, "750000000");
  const missing = await coldPolicy(join(tmp, "empty-key-store"), { action: "context" });
  assert.equal(missing.ok, false);
});

test("encrypted comparison slot encoding distinguishes equality and strict inequalities at radix boundaries", () => {
  const values = new Set([0n, 1n, MAX_ASSET_UNITS - 1n, MAX_ASSET_UNITS]);
  for (let bit = 1n; 1n << bit <= MAX_ASSET_UNITS; bit++) {
    const pivot = 1n << bit;
    for (const unit of [pivot - 1n, pivot, pivot + 1n]) {
      values.add(unit);
      values.add(MAX_ASSET_UNITS - unit);
    }
  }
  const balances = [...values].map((units) => [units, assetSlots("balance", units)]);
  const amounts = [...values].map((units) => [units, assetSlots("amount", units)]);
  for (const [balance, b] of balances)
    for (const [amount, a] of amounts) {
      const subtracted = b.map((slot, index) => slot - a[index]);
      const added = b.map((slot, index) => slot + a[index]);
      assert.equal(hasRangeViolation(subtracted, "debit"), balance < amount);
      assert.equal(hasRangeViolation(added, "credit"), balance + amount > MAX_ASSET_UNITS);
    }
});
