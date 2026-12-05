import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  decodeFunctionData,
  encodeDeployData,
  formatUnits,
  isAddressEqual,
  isHash,
  parseEventLogs,
  toHex,
  zeroAddress,
  zeroHash,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { prepareWalletStore } from "../lib/auth/session.ts";
import { getWorkspaceWalletStore } from "../lib/auth/workspace-store.ts";
import { assetAction, assetSnapshot, relayAssetBatch } from "../lib/assets/service.ts";
import { assetDb } from "../lib/assets/store.ts";
import { inspectOperator } from "../lib/protocol/public-status.ts";
import { assetBinding } from "../lib/assets/types.ts";
import { encryptAssetUnits } from "../lib/assets/asset-client-crypto.ts";
import { assetAbi, tokenAbi } from "../lib/assets/contracts.ts";
import { robinhoodClient, robinhoodGenesis } from "../lib/assets/robinhood.ts";
import { assetClient as sdk } from "../lib/sdk/assets.ts";
import { startRobinhoodEvm } from "./robinhood-evm.mjs";
import { recordWalletDeployment } from "../scripts/robinhood-assets.ts";
import { rehearsalRpc } from "./robinhood-transport-fixture.mjs";

const factory = createRequire(import.meta.url)(
  "../lib/contracts/robinhood-asset-artifacts.json",
).RobinhoodAssetDeployment;
const profile = process.env.ZENO_ASSET_NETWORK === "robinhood-testnet" ? "robinhood-testnet" : "robinhood-mainnet";
const chain = profile === "robinhood-testnet" ? 46630 : 4663;
const otherChain = chain === 46630 ? 4663 : 46630;
const hosted = process.env.ZENO_TEST_HOSTED_ASSETS === "1";
const loopback = process.env.ZENO_TEST_REDIS_REST_LOOPBACK;
if (hosted) {
  assert.equal(chain, 46630, "The hosted fixture supports only Robinhood Testnet.");
  assert.ok(loopback, "Set ZENO_TEST_REDIS_REST_LOOPBACK to a disposable Redis REST fixture.");
  assert.equal(new URL(loopback).origin, loopback.replace(/\/$/, ""));
  assert.equal(new URL(loopback).hostname, "127.0.0.1");
}

async function readFromFreshWorker(token) {
  const worker = fork(new URL("./robinhood-hosted-asset-worker.mjs", import.meta.url), [], {
    execArgv: ["--import", "tsx"], timeout: 30_000,
  });
  return new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("The hosted asset worker exited before returning its observation.")));
    worker.once("message", reply => reply.error ? reject(new Error(reply.error)) : resolve(reply));
    worker.send({ token });
  });
}

// The real wallet/session store, KMS, gateway, Solidity deployments and SDK are
// exercised on a loopback EVM. The adapter lets the test advance L2 finality.
test(profile + (hosted ? " hosted" : "") + " settles encrypted faucet assets end to end", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "zeno-rh-ledger-"));
  const node = await startRobinhoodEvm(chain);
  const rpc = await rehearsalRpc(node, chain);
  const operatorKey = generatePrivateKey(),
    operator = privateKeyToAccount(operatorKey);
  const alice = privateKeyToAccount(generatePrivateKey()),
    bob = privateKeyToAccount(generatePrivateKey());
  try {
    Object.assign(process.env, {
      ZENO_ASSET_NETWORK: profile,
      ZENO_ROBINHOOD_RPC_URL: rpc.url,
      ZENO_ROBINHOOD_MAINNET_RPC_URL: rpc.url,
      ZENO_ROBINHOOD_TESTNET_RPC_URL: rpc.url,
      ZENO_ROBINHOOD_ASSET_MANIFEST: join(dir, "manifest.json"),
      ZENO_DB_PATH: join(dir, "ledger.sqlite"),
      ZENO_ASSET_KMS_DIR: join(dir, "keys"),
      ZENO_ASSET_ALLOWED_WALLETS: hosted ? "*" : [operator.address, alice.address, bob.address].join(","),
      ZENO_ASSET_ADMISSION_MODE: "open",
      ZENO_ASSET_MAX_SHIELD_UNITS: "10000000000",
      ZENO_ASSET_OPERATOR_TX_BUDGET_WEI: "1000000000000000",
      ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI: "10000000000000000",
    });
    delete process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON;
    if (hosted) {
      Object.assign(process.env, {
        VERCEL: "1", VERCEL_ENV: "production", ZENO_ASSET_OPERATOR_MODE: "wallet",
        UPSTASH_REDIS_REST_URL: loopback, UPSTASH_REDIS_REST_TOKEN: "disposable-wallet-test",
        ZENO_AUTH_NAMESPACE: "hosted-asset-test-" + randomUUID(),
        ZENO_TESTNET_KMS_WRAPPING_KEY: randomBytes(32).toString("hex"),
      });
      for (const name of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "ZENO_TESTNET_ASSET_BACKEND_ORIGIN", "ZENO_ASSET_OPERATOR_KEY_FILE"]) delete process.env[name];
    }
    for (const wallet of [operator, alice, bob])
      await node.client.request({ method: "anvil_setBalance", params: [wallet.address, toHex(10n ** 18n)] });
    const deploymentTx = await node.wallet.sendTransaction({
      account: alice,
      chain: null,
      data: encodeDeployData({ abi: factory.abi, bytecode: factory.bytecode, args: [operator.address] }),
    });
    const deployment = await node.client.waitForTransactionReceipt({ hash: deploymentTx });
    const [
      {
        args: { token, endpoint },
      },
    ] = parseEventLogs({ abi: factory.abi, logs: deployment.logs, eventName: "Installed" });
    const installed = await recordWalletDeployment(
      robinhoodClient(chain),
      { chain, sender: alice.address, operator: operator.address },
      deploymentTx,
      process.env.ZENO_ROBINHOOD_ASSET_MANIFEST,
    );
    assert.deepEqual(
      JSON.parse(await readFile(process.env.ZENO_ROBINHOOD_ASSET_MANIFEST, "utf8")),
      installed,
    );
    assert.ok(isAddressEqual(installed.token, token) && isAddressEqual(installed.endpoint, endpoint));
    if (hosted) {
      process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON = JSON.stringify(installed);
      delete process.env.ZENO_ROBINHOOD_ASSET_MANIFEST;
    }
    if (chain === 46630) {
      const status = await inspectOperator();
      assert.equal(status.status, "verified-installation");
      assert.equal(status.walletAccess, hosted ? "public" : "restricted");
      assert.equal(status.deploymentTx, deploymentTx);
      assert.ok(isAddressEqual(status.vault, endpoint));
    }
    async function login(wallet, activeChain = chain) {
      const store = hosted ? getWorkspaceWalletStore() : getWorkspaceWalletStore({}, () => prepareWalletStore(assetDb()));
      const origin = "http://localhost:3123";
      const challenge = await store.issue(wallet.address, activeChain, origin, [chain, otherChain]);
      const signature = await wallet.signMessage({ message: challenge.message });
      const { token } = await store.verify(challenge.token, signature, origin, [chain, otherChain]);
      const session = await store.read(token);
      assert.ok(session && isAddressEqual(session.address, wallet.address) && session.chainId === activeChain);
      return { wallet, token, session };
    }
    const A = await login(alice),
      B = await login(bob),
      O = await login(operator);
    const act = (actor, input) => assetAction(actor.session, actor.token, input);
    const balance = async (actor) => BigInt((await act(actor, { action: "reveal" })).units);
    const snapshot = (actor) => assetSnapshot(actor.session);
    const backing = () =>
      node.client.readContract({ address: endpoint, abi: assetAbi, functionName: "backing" });
    const publicBalance = (owner) =>
      node.client.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [owner] });
    function provider(actor) {
      return {
        async request({ method, params = [] }) {
          if (method === "eth_chainId") return toHex(chain);
          if (method === "eth_accounts") return [actor.wallet.address];
          if (method === "eth_getBlockByNumber" && params[0] === "0x0")
            return { hash: robinhoodGenesis[chain] };
          if (method === "eth_sendTransaction") {
            const [tx] = params;
            assert.ok(isAddressEqual(tx.from, actor.wallet.address));
            return node.wallet.sendTransaction({
              account: actor.wallet,
              chain: null,
              to: tx.to,
              data: tx.data,
              gas: BigInt(tx.gas),
              gasPrice: tx.gasPrice ? BigInt(tx.gasPrice) : undefined,
              value: BigInt(tx.value || 0),
            });
          }
          return node.client.request({ method, params });
        },
      };
    }
    async function wait(hash) {
      const receipt = await node.client.waitForTransactionReceipt({ hash });
      assert.equal(receipt.status, "success");
      return receipt;
    }
    async function sign(actor, state, quote, stage, op, units) {
      const hash = await sdk.sign(
        provider(actor),
        state,
        quote,
        stage,
        op,
        units === undefined ? undefined : formatUnits(units, 6),
      );
      return wait(hash);
    }
    const actors = [A, B, O];
    for (const mode of (hosted ? ["wallet"] : ["file", "wallet"])) {
      await t.test(mode + " settlement, independent finality and reserve reconciliation", async () => {
        process.env.ZENO_ASSET_OPERATOR_MODE = mode;
        if (mode === "file") {
          process.env.ZENO_ASSET_OPERATOR_KEY_FILE = join(dir, "operator.key");
          await writeFile(process.env.ZENO_ASSET_OPERATOR_KEY_FILE, operatorKey, { mode: 0o600 });
        } else {
          // An operator can use the external-wallet path without a key file or the unattended daily budget.
          delete process.env.ZENO_ASSET_OPERATOR_KEY_FILE;
          delete process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI;
        }
        const state = await snapshot(A);
        assert.equal(state.available, true, state.reason);
        assert.equal(state.canonicalChain, chain);
        assert.equal(state.bridgeChain, null);
        if (state.canClaim) await sign(A, state, await act(A, { action: "faucet" }), "faucet");
        const [startAlice, startBob, initialBacking, initialBobPublic] = await Promise.all([
          balance(A),
          balance(B),
          backing(),
          publicBalance(bob.address),
        ]);
        const admission = await act(A, { action: "context" });
        async function prepared(actor, kind, units, recipient = actor.wallet.address) {
          const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)));
          const input = { action: "prepare", kind, nonce, recipient };
          if (kind === "send") {
            const binding = assetBinding(
              state.deployment,
              chain,
              kind,
              actor.wallet.address,
              recipient,
              nonce,
            );
            input.sealed = await encryptAssetUnits(admission, units, binding);
          } else input.publicUnits = String(units);
          const current = await snapshot(actor);
          let review = await act(actor, input);
          if (review.approval) {
            await sign(actor, current, review.approval, "approve", review.operation, units);
            review = await act(actor, { action: "quote", id: review.operation.id });
          }
          const request = await sign(actor, current, review.quote, "request", review.operation, units);
          if (kind === "send") {
            const tx = await node.client.getTransaction({ hash: request.transactionHash });
            const decoded = decodeFunctionData({ abi: assetAbi, data: tx.input });
            assert.equal(decoded.args[4], 0n);
            assert.notEqual(decoded.args[3], zeroHash);
            assert.equal(tx.input.includes(toHex(units, { size: 32 }).slice(2)), false);
          }
          return { id: review.operation.id, request };
        }
        const rawSends = () => rpc.methodCounts.get("eth_sendRawTransaction") || 0;
        async function settle(actor, kind, units, recipient) {
          const prior = await balance(actor),
            submissions = rawSends();
          const { id, request } = await prepared(actor, kind, units, recipient);
          rpc.setFinalized(request.blockNumber - 1n);
          let op = await act(actor, { action: "resume", id, submittedTx: request.transactionHash });
          assert.equal(op.sourceTx, null);
          assert.equal(op.settlementTx, null);
          if (mode === "wallet") await assert.rejects(act(O, { action: "operatorQuote", id }));
          assert.equal(rawSends(), submissions);
          rpc.setFinalized(request.blockNumber);
          op = await act(actor, { action: "resume", id });
          assert.equal(op.sourceTx, request.transactionHash);
          assert.equal(op.status, "pending");
          let settlement;
          if (mode === "wallet") {
            if (!hosted) await relayAssetBatch();
            assert.equal(rawSends(), submissions);
            await assert.rejects(act(actor, { action: "operatorQuote", id }));
            const operatorState = await snapshot(O);
            assert.ok(isAddressEqual(operatorState.operatorWallet, operator.address));
            assert.ok(operatorState.operatorRequests.some((item) => item.id === id));
            assert.equal((await snapshot(actor)).operatorRequests?.length || 0, 0);
            const preview = await act(O, { action: "operatorQuote", id });
            assert.equal(preview.operation.id, id);
            const hash = await sdk.signSettlement(
              provider(O),
              operatorState,
              preview.quote,
              preview.operation,
            );
            settlement = await wait(hash);
            assert.equal(rawSends(), submissions);
          } else {
            assert.equal(rawSends(), submissions + 1);
            assert.equal(
              (await node.client.readContract({
                address: endpoint,
                abi: assetAbi,
                functionName: "settledAt",
                args: [id],
              })) > request.blockNumber,
              true,
            );
          }
          op = await act(actor, { action: "resume", id });
          assert.equal(op.status, "pending");
          assert.equal(op.settlementTx, null);
          assert.equal(await balance(actor), prior);
          rpc.setFinalized(null);
          const confirmed = await act(actor, { action: "resume", id });
          assert.equal(confirmed.status, "completed");
          assert.ok(isHash(confirmed.settlementTx));
          if (settlement) assert.equal(confirmed.settlementTx, settlement.transactionHash);
          const repeated = await act(actor, { action: "resume", id });
          assert.equal(repeated.settlementTx, confirmed.settlementTx);
          assert.equal(rawSends(), submissions + (mode === "file" ? 1 : 0));
          return id;
        }
        const shield = 2_500_001n,
          send = 1_125_001n,
          unshield = 125_001n;
        await settle(A, "shield", shield);
        assert.equal(await balance(A), startAlice + shield);
        const transfer = await settle(A, "send", send, bob.address);
        assert.deepEqual([await balance(A), await balance(B)], [startAlice + shield - send, startBob + send]);
        assert.equal((await act(B, { action: "details", id: transfer })).units, String(send));
        await assert.rejects(act(O, { action: "details", id: transfer }));
        const grant = { action: "grant", id: transfer, reader: operator.address, purpose: "transfer amount", expiresAt: Date.now() + 60_000 };
        await assert.rejects(act(B, grant), /originating wallet/);
        await act(A, grant);
        assert.equal((await act(O, { action: "details", id: transfer })).units, String(send));
        await act(A, { action: "revoke", id: transfer, reader: operator.address });
        await assert.rejects(act(O, { action: "details", id: transfer }));
        await settle(B, "unshield", unshield);
        const expected = initialBacking + shield - unshield;
        assert.equal(await balance(B), startBob + send - unshield);
        assert.equal(await publicBalance(bob.address), initialBobPublic + unshield);
        assert.equal(await backing(), expected);
        assert.equal(await publicBalance(endpoint), expected);
        assert.equal((await balance(A)) + (await balance(B)), expected);
        if (hosted) {
          const recovered = await readFromFreshWorker(B.token);
          assert.equal(recovered.available, true);
          assert.equal(BigInt(recovered.balance), startBob + send - unshield);
          assert.ok(recovered.operations.some(op => op.id === transfer && op.status === "completed"));
        }
        await assert.rejects(
          act(A, {
            action: "prepare",
            kind: "bridge",
            nonce: toHex(1, { size: 32 }),
            recipient: zeroAddress,
            sealed: "unsupported",
          }),
        );
        for (const actor of actors) assert.equal((await snapshot(actor)).chain, chain);
      });
    }
    await t.test("switching the same wallet to the other chain isolates its asset activity and signing", async () => {
      const active = await snapshot(A);
      assert.ok(active.operations.length > 0);
      const switched = await login(alice, otherChain);
      const inactive = await snapshot(switched);
      assert.equal(inactive.chain, otherChain);
      assert.equal(inactive.available, false);
      assert.equal(inactive.deployment, null);
      assert.equal(inactive.canonical, null);
      assert.deepEqual(inactive.operations, []);
      await assert.rejects(act(switched, { action: "faucet" }), /configured asset network/);
      await assert.rejects(act(switched, { action: "resume", id: active.operations[0].id }), /configured asset network/);
      const returned = await login(alice);
      assert.deepEqual((await snapshot(returned)).operations, active.operations);
    });
    for (const outage of ["no operator gas", "sponsorship withdrawn", "unreconciled custody"]) {
      await t.test("owner recovers a pending Shield with " + outage, async () => {
        process.env.ZENO_ASSET_OPERATOR_MODE = "wallet";
        const operatorGas = await node.client.getBalance({ address: operator.address });
        const allowlist = process.env.ZENO_ASSET_ALLOWED_WALLETS;
        const state = await snapshot(A);
        assert.equal(state.available, true, state.reason);
        if (state.canClaim) await sign(A, state, await act(A, { action: "faucet" }), "faucet");
        const units = 750_001n;
        const readBalances = () =>
          Promise.all([publicBalance(alice.address), publicBalance(endpoint), backing(), balance(A)]);
        const balancesBefore = await readBalances();
        const { operation, approval } = await act(A, {
          action: "prepare",
          kind: "shield",
          publicUnits: String(units),
          recipient: alice.address,
          nonce: toHex(crypto.getRandomValues(new Uint8Array(32))),
        });
        if (approval) await sign(A, state, approval, "approve", operation, units);
        const { quote } = await act(A, { action: "quote", id: operation.id });
        const source = await sign(A, state, quote, "request", operation, units);
        const pending = await act(A, {
          action: "resume",
          id: operation.id,
          submittedTx: source.transactionHash,
        });
        assert.equal(pending.status, "pending");
        const [ownerBefore, vaultBefore] = balancesBefore;
        assert.equal(await publicBalance(alice.address), ownerBefore - units);
        assert.equal(await publicBalance(endpoint), vaultBefore + units);
        try {
          if (outage === "no operator gas") {
            await node.client.request({ method: "anvil_setBalance", params: [operator.address, "0x0"] });
          } else if (outage === "sponsorship withdrawn") {
            process.env.ZENO_ASSET_ALLOWED_WALLETS = [operator.address, bob.address].join(",");
          } else {
            // The fixture reports more pending deposits than the vault holds.
            rpc.setPendingDepositReport(vaultBefore + units + 1n);
          }
          const paused = await snapshot(A);
          assert.equal(paused.available, false);
          if (outage === "unreconciled custody") {
            assert.match(paused.reason, /custody/);
            assert.equal(paused.custody, undefined);
            await assert.rejects(act(O, { action: "operatorQuote", id: operation.id }), /custody is inconsistent/);
          }
          const tracked = paused.operations.find((item) => item.id === operation.id);
          assert.equal(tracked?.sourceTx, source.transactionHash);
          await assert.rejects(act(B, { action: "cancel", id: operation.id }), /originating wallet/);
          await assert.rejects(sdk.prepare(paused, { kind: "shield", amount: "1" }));

          const cancel = await act(A, { action: "cancel", id: operation.id });
          const refund = await sign(A, paused, cancel, "cancel", tracked);
          rpc.setFinalized(refund.blockNumber - 1n);
          const waiting = await act(A, { action: "resume", id: operation.id });
          assert.equal(waiting.status, "pending");
          assert.equal(waiting.settlementTx, null);
          rpc.setFinalized(refund.blockNumber);
          const cancelled = await act(A, { action: "resume", id: operation.id });
          assert.equal(cancelled.status, "cancelled");
          assert.equal(cancelled.settlementTx, refund.transactionHash);
          const recorded = (await snapshot(A)).operations.find((op) => op.id === operation.id);
          assert.equal(recorded?.status, "cancelled");
          assert.equal(recorded.settlementTx, refund.transactionHash);
          assert.deepEqual(await readBalances(), balancesBefore);
        } finally {
          rpc.setPendingDepositReport(null);
          rpc.setFinalized(null);
          if (outage === "no operator gas")
            await node.client.request({ method: "anvil_setBalance", params: [operator.address, toHex(operatorGas)] });
          process.env.ZENO_ASSET_ALLOWED_WALLETS = allowlist;
        }
      });
    }
    if (hosted) assert.deepEqual(await readdir(dir), ["manifest.json"], "Hosted requests must keep their ledger and keys off the filesystem.");
  } finally {
    await rpc.close();
    node.stop();
  }
});
