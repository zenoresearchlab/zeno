import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { numberToHex, isHash } from "viem";
import { startLocalRoute } from "../scripts/gateway-local.mjs";
import { prepareWalletStore, issueChallenge, authenticate } from "../lib/auth/session.ts";
import {
  assetAction,
  assetSnapshot,
  prepareAsset,
  resumeAsset,
  relayAssetBatch,
} from "../lib/assets/service.ts";
import { assetDb, byId } from "../lib/assets/store.ts";
import { assetBinding } from "../lib/assets/types.ts";
import { encryptAssetUnits } from "../lib/assets/asset-client-crypto.ts";
import { tokenAbi, assetAbi } from "../lib/assets/contracts.ts";

async function port() {
  const listener = createServer();
  await new Promise((ok, fail) => listener.once("error", fail).listen(0, "127.0.0.1", ok));
  const value = listener.address().port;
  await new Promise((ok) => listener.close(ok));
  return String(value);
}
let tmp;
before(() => {
  tmp = mkdtempSync(join(tmpdir(), "zeno-assets-e2e-"));
  process.env.ZENO_DB_PATH = join(tmp, "assets.sqlite");
  process.env.ZENO_ASSET_KMS_DIR = join(tmp, "keys");
  process.env.ZENO_GATEWAY_MANIFEST = join(tmp, "route.json");
  process.env.ZENO_LOCAL_CHAINS = "1";
  process.env.ZENO_ASSET_NETWORK = "local";
});
after(() => {
  assetDb().close();
  rmSync(tmp, { recursive: true, force: true });
});

const units = (n) => String(BigInt(n) * 1_000_000n);
const nonce = () => "0x" + randomBytes(32).toString("hex");

test("a Robinhood wallet on a local-only workspace gets its own network status", async () => {
  const address = "0x0000000000000000000000000000000000000001";
  for (const [chainId, name] of [[4663, "Robinhood Mainnet"], [46630, "Robinhood Testnet"]]) {
    const result = await assetSnapshot({ address, chainId });
    assert.equal(result.available, false);
    assert.equal(result.reason, `Mock USDC is not configured for ${name} in this workspace.`);
    assert.equal(result.deployment, null);
    assert.equal(result.bridgeChain, null);
    assert.deepEqual(result.operations, []);
  }
});

async function withAssetRoute(run) {
  process.env.ZENO_LOCAL_SOURCE_PORT = await port();
  do {
    process.env.ZENO_LOCAL_DESTINATION_PORT = await port();
  } while (process.env.ZENO_LOCAL_SOURCE_PORT === process.env.ZENO_LOCAL_DESTINATION_PORT);
  const chain = await startLocalRoute();
  try {
    const { source, dest, route } = chain;
    writeFileSync(process.env.ZENO_GATEWAY_MANIFEST, JSON.stringify(route));
    const [, alice, bob, reader] = await source.wallet.getAddresses();
    async function login(node, address, id) {
      const db = prepareWalletStore(assetDb()),
        origin = "http://localhost:3000",
        ids = [31337, 31338];
      const challenge = issueChallenge(db, address, id, origin, ids);
      const signature = await node.wallet.signMessage({ account: address, message: challenge.message });
      const result = await authenticate(db, challenge.token, signature, origin, ids);
      return { address, chainId: id, token: result.token };
    }
    const A = await login(source, alice, 31337),
      B = await login(source, bob, 31337),
      B2 = await login(dest, bob, 31338);
    const C = await login(source, reader, 31337);
    const act = (user, input) => assetAction(user, user.token, input);
    const balance = async (user) => (await act(user, { action: "reveal" })).units;
    const nodeFor = (user) => (user.chainId === 31337 ? source : dest);
    const snapshot = await assetSnapshot(A);
    assert.equal(snapshot.available, true, snapshot.reason);
    const key = await act(A, { action: "context" });
    async function submit(user, quote) {
      const node = nodeFor(user);
      assert.ok(quote && BigInt(quote.feeWei) > 0n);
      const hash = await node.wallet.request({ method: "eth_sendTransaction", params: [quote.transaction] });
      assert.equal((await node.client.waitForTransactionReceipt({ hash })).status, "success");
      return hash;
    }
    async function prepare(user, kind, n, recipient = user.address) {
      const input = { kind, recipient, nonce: nonce() };
      if (kind === "shield" || kind === "unshield") input.publicUnits = units(n);
      else {
        const binding = assetBinding(
          snapshot.deployment,
          user.chainId,
          kind,
          user.address,
          recipient,
          input.nonce,
        );
        input.sealed = await encryptAssetUnits(key, BigInt(units(n)), binding);
      }
      return prepareAsset(user, input);
    }
    async function begin(user, kind, n, recipient = user.address) {
      let draft = await prepare(user, kind, n, recipient);
      if (draft.approval) {
        await submit(user, draft.approval);
        draft = await act(user, { action: "quote", id: draft.operation.id });
      }
      const tx = await submit(user, draft.quote);
      return { id: draft.operation.id, tx };
    }
    const backing = () =>
      source.client.readContract({ abi: assetAbi, address: route.assets.canonical, functionName: "backing" });
    const escrow = () =>
      source.client.readContract({
        abi: tokenAbi,
        address: route.assets.token,
        functionName: "balanceOf",
        args: [route.assets.canonical],
      });
    const settle = async (user, draft) => {
      let record;
      for (let i = 0; i < 4; i++) {
        record = await resumeAsset(user, draft.id, draft.tx);
        if (record.status === "completed" || record.status === "failed") return record;
      }
      assert.fail("Operation did not settle: " + JSON.stringify(record));
    };
    await run({ source, dest, route, A, B, B2, C, act, prepare, balance, submit, begin, backing, escrow, settle });
  } finally {
    chain.stop();
  }
}

test("two wallets settle six-decimal confidential assets across the paired EVMs", () => withAssetRoute(
  async ({ source, dest, route, A, B, B2, C, act, balance, submit, begin, backing, escrow, settle }) => {
    const { address: alice } = A, { address: bob } = B, { address: reader } = C;
    await submit(A, await act(A, { action: "faucet" }));
    const funded = await assetSnapshot(A);
    assert.equal(funded.publicUnits, units(1000));
    assert.equal(funded.balanceRef, undefined);
    const deposit = await begin(A, "shield", 1000);
    assert.equal(await escrow(), BigInt(units(1000)));
    assert.equal((await settle(A, deposit)).status, "completed");
    const revealed = await act(A, { action: "reveal" });
    assert.equal(revealed.units, units(1000));
    assert.equal(revealed.deployment, funded.deployment);
    const reads = () => assetDb().prepare(
      "SELECT COUNT(*) AS count FROM asset_disclosure_audit WHERE event='balance_read'",
    ).get().count;
    const beforePoll = reads();
    const snapshot = await assetSnapshot(A, true);
    assert.equal(snapshot.balanceRef, revealed.balanceRef);
    assert.equal(reads(), beforePoll);
    const transfer = await begin(A, "send", 250, bob);
    // A damaged local backup must not produce a commitment. Restoring the
    // original ciphertext lets the same wallet request finish exactly once.
    const transferRef = byId(transfer.id).amount_ref;
    const database = assetDb();
    const original = database.prepare("SELECT body FROM asset_ciphers WHERE ref=?").get(transferRef).body;
    database.prepare("UPDATE asset_ciphers SET body=? WHERE ref=?").run("unreadable record", transferRef);
    const paused = await resumeAsset(A, transfer.id);
    assert.equal(paused.status, "pending");
    assert.equal(paused.settlementTx, null);
    assert.ok(paused.error);
    assert.equal(await balance(A), units(1000));
    assert.equal(await balance(B), "0");
    database.prepare("UPDATE asset_ciphers SET body=? WHERE ref=?").run(original, transferRef);
    assert.equal((await settle(A, transfer)).status, "completed");
    assert.equal(await balance(A), units(750));
    assert.equal(await balance(B), units(250));
    const auditBalance = database.prepare(
      "SELECT * FROM asset_disclosure_audit WHERE subject=? AND event='balance_read' ORDER BY id DESC LIMIT 1",
    ).get(alice.toLowerCase());
    const confirmedBalanceRef = await source.client.readContract({
      address: route.assets.canonical, abi: assetAbi, functionName: "balanceRef", args: [alice],
    });
    assert.equal(auditBalance.commitment, confirmedBalanceRef);
    assert.notEqual(confirmedBalanceRef, revealed.balanceRef);
    assert.equal((await assetSnapshot(A, true)).balanceRef, confirmedBalanceRef);
    assert.equal(auditBalance.operation_id, null);
    assert.equal(auditBalance.actor, alice.toLowerCase());
    assert.equal(auditBalance.reader, alice.toLowerCase());
    const expiresAt = Date.now() + 60000;
    assert.equal((await act(B2, { action: "details", id: transfer.id })).units, units(250));
    await assert.rejects(act(C, { action: "details", id: transfer.id }));
    await act(A, {
      action: "grant",
      id: transfer.id,
      reader,
      purpose: "transfer amount",
      expiresAt,
    });
    assert.equal((await act(C, { action: "details", id: transfer.id })).units, units(250));
    // Exercise a temporary storage failure after KMS authorization and during a change of access.
    database.exec(`CREATE TEMP TRIGGER unavailable_audit BEFORE INSERT ON asset_disclosure_audit
      BEGIN SELECT RAISE(ABORT,'audit storage unavailable'); END`);
    try {
      await assert.rejects(balance(A), /audit storage unavailable/);
      await assert.rejects(act(C, { action: "details", id: transfer.id }), /audit storage unavailable/);
      await assert.rejects(act(A, { action: "revoke", id: transfer.id, reader }), /audit storage unavailable/);
      await assert.rejects(act(A, {
        action: "grant", id: transfer.id, reader, purpose: "transfer amount", expiresAt: expiresAt + 10000,
      }), /audit storage unavailable/);
    } finally {
      database.exec("DROP TRIGGER unavailable_audit");
    }
    assert.equal(database.prepare("SELECT expires_at FROM asset_grants WHERE operation_id=? AND reader=?")
      .get(transfer.id, reader.toLowerCase()).expires_at, expiresAt);
    await act(A, { action: "revoke", id: transfer.id, reader });
    await assert.rejects(act(C, { action: "details", id: transfer.id }));
    const audit = database.prepare("SELECT * FROM asset_disclosure_audit WHERE operation_id=? ORDER BY id")
      .all(transfer.id);
    assert.deepEqual(audit.map((entry) => [entry.event, entry.actor, entry.actor_chain, entry.reader, entry.expires_at]), [
      ["amount_read", bob.toLowerCase(), 31338, bob.toLowerCase(), null],
      ["grant", alice.toLowerCase(), 31337, reader.toLowerCase(), expiresAt],
      ["amount_read", reader.toLowerCase(), 31337, reader.toLowerCase(), expiresAt],
      ["revoke", alice.toLowerCase(), 31337, reader.toLowerCase(), expiresAt],
    ]);
    const transferRow = byId(transfer.id);
    for (const entry of audit) {
      assert.equal(entry.deployment, transferRow.deployment);
      assert.equal(entry.subject, alice.toLowerCase());
      assert.equal(entry.chain, 31337);
      assert.equal(entry.commitment, transferRef);
      assert.ok(entry.recorded_at > 0 && entry.recorded_at <= Date.now());
    }
    const outbound = await begin(B, "bridge", 100);
    // Simulate the origin tab closing after its wallet broadcasts, before
    // reporting any transaction hash. Discover the canonical event by ID.
    const batch = await relayAssetBatch();
    assert.ok(batch.advanced >= 1);
    const transit = (await assetSnapshot(B)).operations.find((x) => x.id === outbound.id);
    assert.equal(transit.status, "in transit");
    assert.equal(transit.destinationTx, null);
    assert.equal(await balance(B), units(150));
    assert.equal(await balance(B2), "0");
    assert.equal(
      BigInt(await balance(A)) +
        BigInt(await balance(B)) +
        BigInt((await act(B, { action: "details", id: outbound.id })).units),
      await backing(),
    );
    await assert.rejects(act(B, { action: "cancel", id: outbound.id }));
    await relayAssetBatch();
    const landed = (await assetSnapshot(B)).operations.find((x) => x.id === outbound.id);
    assert.ok(isHash(landed.destinationTx));
    assert.equal(await balance(B2), units(100));
    assert.equal((await resumeAsset(B, outbound.id)).destinationTx, landed.destinationTx);
    assert.equal(await balance(B2), units(100));
    for (const [node, tx] of [
      [source, transfer.tx],
      [source, outbound.tx],
      [source, landed.settlementTx],
      [dest, landed.destinationTx],
    ]) {
      const data = await node.client.getTransaction({ hash: tx });
      const bytes = [100, 250].map((n) => numberToHex(BigInt(units(n)), { size: 32 }).slice(2));
      const receipt = await node.client.getTransactionReceipt({ hash: tx });
      for (const word of bytes) {
        assert.ok(!data.input.includes(word));
        assert.ok(
          receipt.logs.every((log) => !log.data.includes(word) && log.topics.every((t) => !t.includes(word))),
        );
      }
    }
    const inbound = await begin(B2, "bridge", 100);
    assert.equal((await settle(B2, inbound)).status, "completed");
    assert.equal(await balance(B2), "0");
    const redemption = await begin(B, "unshield", 50);
    assert.equal((await settle(B, redemption)).status, "completed");
    await settle(B, redemption);
    assert.equal((await assetSnapshot(B)).publicUnits, units(50));
    assert.equal(await balance(B), units(200));
    assert.equal(await backing(), BigInt(units(950)));
    assert.equal(await backing(), await escrow());
    assert.equal(
      BigInt(await balance(A)) + BigInt(await balance(B)) + BigInt(await balance(B2)),
      await escrow(),
    );
    assert.ok(
      (await assetSnapshot(B)).operations
        .filter((x) => x.status === "completed")
        .every((x) => isHash(x.sourceTx) && isHash(x.settlementTx)),
    );
    await assert.rejects(
      prepareAsset(A, { kind: "send", nonce: nonce(), recipient: bob, sealed: "invalid" }),
    );
    await assert.rejects(
      prepareAsset(A, { kind: "send", nonce: nonce(), recipient: bob, publicUnits: "100" }),
    );
    await assert.rejects(act(C, { action: "cancel", id: redemption.id }));

    // Two confirmed requests compete for the same 200 cUSDC. The previous
    // balance commitment serializes them even when different workers race.
    const one = await begin(B, "send", 125, alice),
      two = await begin(B, "send", 125, alice);
    await Promise.all([resumeAsset(B, one.id), resumeAsset(B, two.id)]);
    const races = [await settle(B, one), await settle(B, two)];
    assert.deepEqual(races.map((r) => r.status).sort(), ["completed", "failed"]);
    assert.equal(await balance(B), units(75));
    assert.equal(await balance(A), units(875));
    const failed = races.find((r) => r.status === "failed");
    const recipientView = (await assetSnapshot(A)).operations.find((r) => r.id === failed.id);
    assert.equal(recipientView.status, "pending");
    assert.equal(recipientView.error, null);
    await submit(B, await act(B, { action: "cancel", id: failed.id }));
    assert.equal((await resumeAsset(B, failed.id)).status, "cancelled");
    assert.equal(await backing(), await escrow());
    assert.equal(byId(transfer.id).public_units, "0");
  },
));

test("Alice bridges 250 of 1,000 cUSDC to Bob, who returns and redeems them during an admission pause", () => withAssetRoute(
  async ({ source, dest, route, A, B, B2, act, prepare, balance, submit, begin, backing, escrow, settle }) => {
    const canonical = { address: route.assets.canonical, abi: assetAbi };
    const satellite = { address: route.assets.satellite, abi: assetAbi };

    async function checkLedger({ alice, bob = 0, satelliteBob = 0, transit = 0, pending = 0 }) {
      const [aliceUnits, bobUnits, satelliteUnits, held, liability, deposits, snapshot] = await Promise.all([
        balance(A), balance(B), balance(B2), escrow(), backing(),
        source.client.readContract({ ...canonical, functionName: "pendingDeposits" }),
        assetSnapshot(A),
      ]);
      assert.deepEqual([aliceUnits, bobUnits, satelliteUnits], [alice, bob, satelliteBob].map(units));
      assert.equal(deposits, BigInt(units(pending)));
      assert.equal(liability, BigInt(aliceUnits) + BigInt(bobUnits) + BigInt(satelliteUnits) + BigInt(units(transit)));
      assert.equal(held, liability + deposits);
      assert.equal(snapshot.custody.escrowUnits, held.toString());
      assert.equal(snapshot.custody.backingUnits, liability.toString());
      assert.equal(snapshot.custody.pendingDepositUnits, deposits.toString());
    }

    async function checkBridgeReceipts(draft, owner, from, to, fromContract, toContract) {
      const delivered = await resumeAsset(owner, draft.id);
      assert.equal(delivered.status, "completed");
      assert.equal(delivered.sourceTx, draft.tx);
      assert.ok(isHash(delivered.settlementTx) && isHash(delivered.destinationTx));
      const again = await resumeAsset(owner, draft.id);
      assert.equal(again.settlementTx, delivered.settlementTx);
      assert.equal(again.destinationTx, delivered.destinationTx);
      for (const [chain, contract, eventName, expectedTx] of [
        [from, fromContract, "Requested", draft.tx],
        [from, fromContract, "Settled", delivered.settlementTx],
        [to, toContract, "BridgeReceived", delivered.destinationTx],
      ]) {
        const logs = await chain.client.getContractEvents({
          ...contract, eventName, args: { id: draft.id }, fromBlock: 0n, toBlock: "latest",
        });
        assert.deepEqual(logs.map((log) => log.transactionHash), [expectedTx]);
      }
    }

    await submit(A, await act(A, { action: "faucet" }));
    const deposit = await begin(A, "shield", 1000);
    await checkLedger({ alice: 0, pending: 1000 });
    assert.equal((await settle(A, deposit)).status, "completed");
    await checkLedger({ alice: 1000 });

    const outbound = await begin(A, "bridge", 250, B.address);
    assert.equal((await relayAssetBatch()).advanced, 1);
    const transit = (await assetSnapshot(B2)).operations.find((op) => op.id === outbound.id);
    assert.equal(transit.status, "in transit");
    assert.equal(transit.destinationTx, null);
    assert.equal(transit.recipient, B.address.toLowerCase());
    assert.equal((await act(A, { action: "details", id: outbound.id })).units, units(250));
    await checkLedger({ alice: 750, transit: 250 });

    const previousMode = process.env.ZENO_ASSET_ADMISSION_MODE;
    process.env.ZENO_ASSET_ADMISSION_MODE = "exit-only";
    try {
      await assert.rejects(prepare(A, "bridge", 1, B.address), /exit.only|paused|admission/i);
      await assert.rejects(prepare(A, "send", 1, B.address), /exit.only|paused|admission/i);
      assert.equal((await relayAssetBatch()).advanced, 1);
      await checkBridgeReceipts(outbound, A, source, dest, canonical, satellite);
      await checkLedger({ alice: 750, satelliteBob: 250 });

      const returning = await begin(B2, "bridge", 250);
      const returningDebit = await resumeAsset(B2, returning.id, returning.tx);
      assert.equal(returningDebit.status, "in transit");
      assert.equal(returningDebit.destinationTx, null);
      await checkLedger({ alice: 750, transit: 250 });
      await checkBridgeReceipts(returning, B2, dest, source, satellite, canonical);
      await checkLedger({ alice: 750, bob: 250 });

      const redeem = await begin(B, "unshield", 250);
      assert.equal((await assetSnapshot(B)).publicUnits, "0");
      const released = await settle(B, redeem);
      assert.equal(released.status, "completed");
      assert.equal((await resumeAsset(B, redeem.id)).settlementTx, released.settlementTx);
      assert.equal((await assetSnapshot(B)).publicUnits, units(250));
      await checkLedger({ alice: 750 });
    } finally {
      if (previousMode === undefined) delete process.env.ZENO_ASSET_ADMISSION_MODE;
      else process.env.ZENO_ASSET_ADMISSION_MODE = previousMode;
    }
  },
));
