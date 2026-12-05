import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getAbiItem, decodeFunctionData, parseEventLogs, toHex, zeroHash } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { startRobinhoodEvm } from "./robinhood-evm.mjs";
import { rehearsalRpc } from "./robinhood-transport-fixture.mjs";
import {
  assetEventTx,
  verifiedAssetRoute,
  writeAssetSettlement,
  quoteWalletSettlement,
  readCustodyAccounting,
} from "../lib/assets/contracts.ts";
import {
  robinhoodClient,
  currentRobinhoodManifest,
  robinhoodGenesis,
  verifyRobinhoodManifest,
  publicSettlementReady,
  getPublicOperatorAccess,
} from "../lib/assets/robinhood.ts";
import { getProtocolDb } from "../lib/protocol/db.ts";
const artifacts = createRequire(import.meta.url)("../lib/contracts/robinhood-asset-artifacts.json");
const factory = artifacts.RobinhoodAssetDeployment,
  endpointAbi = artifacts.RobinhoodAssetEndpoint.abi,
  tokenAbi = artifacts.RobinhoodMockUSDC.abi;

test("testnet settlement and mainnet USDG verification can use separate RPC providers", (t) => {
  const names = ["ZENO_ROBINHOOD_RPC_URL", "ZENO_ROBINHOOD_MAINNET_RPC_URL", "ZENO_ROBINHOOD_TESTNET_RPC_URL"];
  const previous = names.map(name => process.env[name]);
  t.after(() => names.forEach((name, i) => {
    if (previous[i] === undefined) delete process.env[name];
    else process.env[name] = previous[i];
  }));
  process.env.ZENO_ROBINHOOD_RPC_URL = "https://legacy.example";
  process.env.ZENO_ROBINHOOD_MAINNET_RPC_URL = "https://archive.example";
  process.env.ZENO_ROBINHOOD_TESTNET_RPC_URL = "https://testnet.example";
  assert.equal(robinhoodClient(4663).transport.url, "https://archive.example");
  assert.equal(robinhoodClient(46630).transport.url, "https://testnet.example");
  delete process.env.ZENO_ROBINHOOD_TESTNET_RPC_URL;
  assert.equal(robinhoodClient(46630).transport.url, "https://legacy.example");
});

test("asset transport verifies finality and bounds settlements signed by the operator service or wallet", async () => {
  const chain = 4663,
    node = await startRobinhoodEvm(chain),
    proxy = await rehearsalRpc(node, chain);
  const tmp = mkdtempSync(join(tmpdir(), "zeno-public-transport-"));
  try {
    process.env.ZENO_ASSET_NETWORK = "robinhood-mainnet";
    process.env.ZENO_DB_PATH = join(tmp, "history.sqlite");
    process.env.ZENO_ROBINHOOD_RPC_URL = proxy.url;
    process.env.ZENO_ROBINHOOD_ASSET_MANIFEST = join(tmp, "manifest.json");
    process.env.ZENO_ASSET_OPERATOR_KEY_FILE = join(tmp, "dev-signer");
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "100000000000000000";
    process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI = "200000000000000000";
    const key = generatePrivateKey(),
      operator = privateKeyToAccount(key).address;
    writeFileSync(process.env.ZENO_ASSET_OPERATOR_KEY_FILE, key, { mode: 0o600 });
    const [owner, other] = node.accounts;
    await node.client.request({ method: "anvil_setBalance", params: [operator, toHex(10n ** 18n)] });
    const deploymentTx = await node.wallet.deployContract({
      abi: factory.abi,
      bytecode: factory.bytecode,
      args: [operator],
      account: owner,
      chain: null,
    });
    const receipt = await node.client.waitForTransactionReceipt({ hash: deploymentTx });
    const [installed] = parseEventLogs({ abi: factory.abi, logs: receipt.logs, eventName: "Installed" });
    const { token, endpoint } = installed.args;
    const manifest = {
      version: 1,
      chainId: chain,
      genesisHash: robinhoodGenesis[chain],
      deploymentTx,
      deploymentBlockHash: receipt.blockHash,
      factory: receipt.contractAddress,
      token,
      endpoint,
      operator,
    };
    await assert.rejects(verifyRobinhoodManifest(manifest, chain, node.client), /matching finalized/);
    proxy.setFinalized(0);
    await assert.rejects(verifyRobinhoodManifest(manifest, chain), /matching finalized/);
    proxy.setFinalized(null);
    assert.deepEqual(await verifyRobinhoodManifest(manifest, chain), manifest);
    await assert.rejects(verifyRobinhoodManifest({ ...manifest, operator: other }, chain));
    await assert.rejects(verifyRobinhoodManifest({ ...manifest, token: endpoint }, chain));
    await assert.rejects(verifyRobinhoodManifest(manifest, 46630));
    writeFileSync(process.env.ZENO_ROBINHOOD_ASSET_MANIFEST, JSON.stringify(manifest));
    const route = await verifiedAssetRoute(chain);
    process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON = JSON.stringify(manifest);
    await assert.rejects(currentRobinhoodManifest(chain), /one Robinhood asset manifest source/);
    delete process.env.ZENO_ROBINHOOD_ASSET_MANIFEST;
    try {
      assert.deepEqual(await currentRobinhoodManifest(chain), manifest);
      process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON = JSON.stringify({ ...manifest, operator: other });
      await assert.rejects(currentRobinhoodManifest(chain), /Installer receipt/);
    } finally {
      delete process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON;
      process.env.ZENO_ROBINHOOD_ASSET_MANIFEST = join(tmp, "manifest.json");
    }
    assert.equal(await publicSettlementReady(chain, operator), true);
    assert.equal(getPublicOperatorAccess(chain, owner), false);
    const walletTx = async (address, abi, functionName, args = []) => {
      const hash = await node.wallet.writeContract({
        abi,
        address,
        functionName,
        args,
        account: owner,
        chain: null,
      });
      const r = await node.client.waitForTransactionReceipt({ hash });
      assert.equal(r.status, "success");
      return r;
    };
    await walletTx(token, tokenAbi, "faucet");
    await walletTx(token, tokenAbi, "approve", [endpoint, 5n]);
    const prepare = async (n) => {
      const r = await walletTx(endpoint, endpointAbi, "request", [
        0,
        owner,
        toHex(n, { size: 32 }),
        toHex(n + 2, { size: 32 }),
        1n,
      ]);
      const [event] = parseEventLogs({
        abi: [getAbiItem({ abi: endpointAbi, name: "Requested" })],
        logs: r.logs,
      });
      return { r, id: event.args.id };
    };
    const { r, id } = await prepare(1);
    proxy.setFinalized(r.blockNumber - 1n);
    assert.equal(await assetEventTx(route, chain, id, "Requested"), null);
    const beforeDeposit = await readCustodyAccounting(route);
    assert.equal(beforeDeposit.blockNumber, String(r.blockNumber - 1n));
    assert.equal(beforeDeposit.pendingDepositUnits, "0");
    proxy.setFinalized(null);
    assert.equal(await assetEventTx(route, chain, id, "Requested"), r.transactionHash);
    const deposited = await readCustodyAccounting(route);
    assert.equal(deposited.blockHash, r.blockHash);
    assert.equal(deposited.escrowUnits, "1");
    assert.equal(deposited.pendingDepositUnits, "1");
    assert.equal(deposited.shieldHeadroomUnits, beforeDeposit.shieldHeadroomUnits);
    const args = [id, zeroHash, toHex(9, { size: 32 }), zeroHash, zeroHash];
    await assert.rejects(writeAssetSettlement(route, chain, args), /not eligible/);
    process.env.ZENO_ASSET_ALLOWED_WALLETS = owner;
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "1";
    await assert.rejects(writeAssetSettlement(route, chain, args), /transaction budget/);
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "100000000000000000";
    proxy.dropBroadcastResponse();
    await assert.rejects(writeAssetSettlement(route, chain, args), /pending/);
    assert.ok(await assetEventTx(route, chain, id, "Settled"));
    const db = getProtocolDb();
    const journal = db.prepare("SELECT count(*) AS n FROM asset_operator_txs").get();
    assert.equal(journal.n, 1);
    // A second signed transaction cannot exceed the account's cumulative cap.
    const second = await prepare(2);
    const spent = BigInt(
      db.prepare("SELECT CAST(fee_bound AS TEXT) AS fee FROM asset_operator_txs").get().fee,
    );
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = String(spent);
    process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI = String(spent);
    await assert.rejects(
      writeAssetSettlement(route, chain, [second.id, args[2], toHex(10, { size: 32 }), zeroHash, zeroHash]),
      /budget/,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM asset_operator_txs").get().n, 1);
    assert.equal(proxy.methodCounts.get("eth_sendRawTransaction"), 1);
    assert.equal(await robinhoodClient(chain).getChainId(), chain);
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "100000000000000000";
    process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI = "200000000000000000";
    process.env.ZENO_ASSET_ALLOWED_WALLETS = "*";
    assert.equal(getPublicOperatorAccess(chain, other), true);
    const secondArgs = [second.id, args[2], toHex(12, { size: 32 }), zeroHash, zeroHash];
    proxy.interruptNextSend();
    await assert.rejects(writeAssetSettlement(route, chain, secondArgs), /pending/);
    await walletTx(endpoint, endpointAbi, "cancel", [second.id]);
    const third = await prepare(3),
      thirdArgs = [third.id, args[2], toHex(13, { size: 32 }), zeroHash, zeroHash];
    // The outstanding signed nonce still has to be consumed after its owner
    // cancels. Rechecking a different request resolves the interrupted journal.
    await assert.rejects(writeAssetSettlement(route, chain, thirdArgs));
    assert.equal(db.prepare("SELECT count(*) AS n FROM asset_operator_txs").get().n, 2);
    await writeAssetSettlement(route, chain, thirdArgs);
    assert.ok(await assetEventTx(route, chain, third.id, "Settled"));
    assert.equal(db.prepare("SELECT count(*) AS n FROM asset_operator_txs").get().n, 3);
    assert.equal(await assetEventTx(route, chain, second.id, "Settled"), null);

    // The same pinned operator can explicitly review a fee-bounded transaction
    // in its wallet. The unauthenticated RPC never receives a server signature.
    const fourth = await prepare(4),
      fourthArgs = [fourth.id, thirdArgs[2], toHex(14, { size: 32 }), zeroHash, zeroHash];
    await assert.rejects(
      quoteWalletSettlement(route, chain, operator, fourthArgs),
      /configured settlement operator/,
    );
    process.env.ZENO_ASSET_OPERATOR_MODE = "wallet";
    const rawCalls = proxy.methodCounts.get("eth_sendRawTransaction");
    // Even with a valid signer file temporarily still installed, automatic
    // settlement must refuse this action. A later wallet quote needs no file.
    await assert.rejects(writeAssetSettlement(route, chain, fourthArgs), /in its wallet/);
    delete process.env.ZENO_ASSET_OPERATOR_KEY_FILE;
    delete process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI;
    assert.equal(await publicSettlementReady(chain, operator), true);
    await assert.rejects(
      quoteWalletSettlement(route, chain, other, fourthArgs),
      /configured settlement operator/,
    );
    proxy.setFinalized(fourth.r.blockNumber - 1n);
    await assert.rejects(quoteWalletSettlement(route, chain, operator, fourthArgs), /not finalized/);
    proxy.setFinalized(null);
    process.env.ZENO_ASSET_ALLOWED_WALLETS = other;
    await assert.rejects(quoteWalletSettlement(route, chain, operator, fourthArgs), /not eligible/);
    process.env.ZENO_ASSET_ALLOWED_WALLETS = owner;
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "1";
    await assert.rejects(quoteWalletSettlement(route, chain, operator, fourthArgs), /transaction budget/);
    process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI = "100000000000000000";
    const quote = await quoteWalletSettlement(route, chain, operator, fourthArgs),
      tx = quote.transaction;
    assert.equal(tx.to.toLowerCase(), endpoint.toLowerCase());
    assert.equal(tx.from.toLowerCase(), operator.toLowerCase());
    assert.equal(BigInt(tx.value), 0n);
    assert.equal(BigInt(tx.chainId), BigInt(chain));
    assert.deepEqual(decodeFunctionData({ abi: endpointAbi, data: tx.data }).args, fourthArgs);
    assert.equal(BigInt(tx.gas) * BigInt(tx.gasPrice), BigInt(quote.feeWei));
    assert.equal(proxy.methodCounts.get("eth_sendRawTransaction"), rawCalls);
    assert.equal(db.prepare("SELECT count(*) AS n FROM asset_operator_txs").get().n, 3);
    const nonce = await node.client.getTransactionCount({ address: operator });
    const signed = await privateKeyToAccount(key).signTransaction({
      type: "legacy",
      chainId: chain,
      to: tx.to,
      data: tx.data,
      gas: BigInt(tx.gas),
      gasPrice: BigInt(tx.gasPrice),
      nonce,
      value: 0n,
    });
    const externalHash = await node.client.sendRawTransaction({ serializedTransaction: signed });
    assert.equal((await node.client.waitForTransactionReceipt({ hash: externalHash })).status, "success");
    assert.equal(await assetEventTx(route, chain, fourth.id, "Settled"), externalHash);
    await assert.rejects(quoteWalletSettlement(route, chain, operator, fourthArgs), /not eligible/);
    process.env.ZENO_ASSET_OPERATOR_MODE = "bad";
    assert.equal(await publicSettlementReady(chain, operator), false);
  } finally {
    await proxy.close();
    node.stop();
  }
});
