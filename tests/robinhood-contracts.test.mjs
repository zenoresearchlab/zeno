import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import {
  encodeAbiParameters,
  encodeDeployData,
  getAddress,
  isAddressEqual,
  keccak256,
  parseAbiParameters,
  stringToHex,
  toHex,
  zeroAddress,
  zeroHash,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { startRobinhoodEvm } from "./robinhood-evm.mjs";
import { deploymentPlan, checkSignedDeployment, receiptManifest } from "../scripts/robinhood-assets.ts";

const art = createRequire(import.meta.url)("../lib/contracts/robinhood-asset-artifacts.json");
const factory = art.RobinhoodAssetDeployment;
const token = art.RobinhoodMockUSDC;
const vault = art.RobinhoodAssetEndpoint;
const ref = () => toHex(randomBytes(32));
const unit = 1000000n;
for (const chain of [4663, 46630])
  test("standalone mock custody and signed deployment on disposable domain " + chain, async () => {
    const evm = await startRobinhoodEvm(chain);
    try {
      const { client, wallet, accounts } = evm;
      const deployer = privateKeyToAccount(generatePrivateKey());
      const [operator, alice, bob] = accounts;
      await client.request({ method: "anvil_setBalance", params: [deployer.address, toHex(10n ** 18n)] });
      const intent = { chain, operator, sender: deployer.address };
      const plan = await deploymentPlan(client, intent);
      assert.ok(plan.funded);
      assert.equal(plan.transaction.value, "0x0");
      const raw = await deployer.signTransaction({
        chainId: chain,
        type: "legacy",
        data: plan.transaction.data,
        nonce: Number(plan.transaction.nonce),
        gas: BigInt(plan.transaction.gas),
        gasPrice: BigInt(plan.transaction.gasPrice),
        value: 0n,
      });
      const signed = await checkSignedDeployment(raw, intent, BigInt(plan.maximumFeeWei));
      await assert.rejects(
        checkSignedDeployment(
          raw,
          { ...intent, chain: chain === 4663 ? 46630 : 4663 },
          BigInt(plan.maximumFeeWei),
        ),
      );
      await assert.rejects(
        checkSignedDeployment(raw, { ...intent, sender: bob }, BigInt(plan.maximumFeeWei)),
      );
      await assert.rejects(
        checkSignedDeployment(raw, { ...intent, operator: alice }, BigInt(plan.maximumFeeWei)),
      );
      await assert.rejects(checkSignedDeployment(raw, intent, BigInt(plan.maximumFeeWei) - 1n));
      assert.equal(await client.sendRawTransaction({ serializedTransaction: raw }), signed.hash);
      await client.waitForTransactionReceipt({ hash: signed.hash });
      await assert.rejects(receiptManifest(client, intent, signed.hash), /awaiting finalized/);
      await client.request({ method: "anvil_mine", params: ["0x80"] });
      const installed = await receiptManifest(client, intent, signed.hash);
      assert.ok(isAddressEqual(installed.operator, operator));
      assert.equal(await client.getCode({ address: installed.token }), token.runtime);
      assert.equal(await client.getCode({ address: installed.endpoint }), vault.runtime);
      const T = { address: installed.token, abi: token.abi },
        V = { address: installed.endpoint, abi: vault.abi };
      const read = (contract, functionName, args = []) =>
        client.readContract({ ...contract, functionName, args });
      const write = async (account, contract, functionName, args = []) => {
        const hash = await wallet.writeContract({ ...contract, functionName, account, args, chain: null });
        assert.equal((await client.waitForTransactionReceipt({ hash })).status, "success");
      };
      const reject = (account, contract, functionName, args = []) =>
        assert.rejects(client.simulateContract({ ...contract, functionName, args, account }));
      assert.equal(await read(V, "canonicalChain"), BigInt(chain));
      assert.equal(await read(V, "peerChain"), 0n);
      assert.equal(await read(V, "peer"), zeroAddress);
      assert.equal(await read(T, "decimals"), 6);
      await assert.rejects(
        client.estimateGas({
          account: operator,
          data: encodeDeployData({ abi: vault.abi, bytecode: vault.bytecode, args: [alice, operator] }),
        }),
      );
      await write(alice, T, "faucet");
      await reject(alice, T, "faucet");
      await write(alice, T, "approve", [installed.endpoint, 1000n * unit]);
      async function request(owner, kind, recipient, units) {
        const nonce = ref(),
          cipher = ref(),
          args = [kind, recipient, nonce, cipher, units];
        const id = keccak256(
          encodeAbiParameters(
            parseAbiParameters(
              "bytes32,uint256,address,uint256,address,address,address,uint8,address,bytes32,bytes32,uint256",
            ),
            [
              keccak256(stringToHex("zeno:confidential-asset:v1")),
              BigInt(chain),
              installed.endpoint,
              0n,
              zeroAddress,
              installed.token,
              owner,
              kind,
              recipient,
              nonce,
              cipher,
              units,
            ],
          ),
        );
        await write(owner, V, "request", args);
        assert.equal(getAddress((await read(V, "requests", [id]))[0]), getAddress(owner));
        return id;
      }
      const shield = await request(alice, 0, alice, 1000n * unit),
        aliceFirst = ref();
      await reject(bob, V, "settle", [shield, zeroHash, aliceFirst, zeroHash, zeroHash]);
      await write(operator, V, "settle", [shield, zeroHash, aliceFirst, zeroHash, zeroHash]);
      assert.equal(await read(V, "backing"), 1000n * unit);
      const send = await request(alice, 1, bob, 0n),
        aliceNext = ref(),
        bobState = ref();
      await write(operator, V, "settle", [send, aliceFirst, aliceNext, zeroHash, bobState]);
      await reject(operator, V, "settle", [send, aliceFirst, aliceNext, zeroHash, bobState]);
      assert.equal(await read(V, "balanceRef", [bob]), bobState);
      await reject(alice, V, "request", [2, bob, ref(), ref(), 0n]);
      await reject(alice, V, "request", [1, bob, ref(), ref(), unit]);
      const redeem = await request(bob, 3, bob, 50n * unit),
        redeemed = ref();
      await reject(alice, V, "cancel", [redeem]);
      await write(operator, V, "settle", [redeem, bobState, redeemed, zeroHash, zeroHash]);
      assert.equal(await read(V, "backing"), 950n * unit);
      assert.equal(await read(T, "balanceOf", [installed.endpoint]), 950n * unit);
      assert.equal(await read(T, "balanceOf", [bob]), 50n * unit);
    } finally {
      evm.stop();
    }
  });

test("standalone Robinhood factory rejects an unsupported chain", async () => {
  const evm = await startRobinhoodEvm(31337);
  try {
    const sender = evm.accounts[0];
    const data = encodeDeployData({ abi: factory.abi, bytecode: factory.bytecode, args: [sender] });
    await assert.rejects(evm.client.estimateGas({ account: sender, data }));
  } finally {
    evm.stop();
  }
});

test("browser deployment uses the reviewed EIP-1193 wallet, gas ceiling and loopback session", async () => {
  const { startDeploymentWallet } = await import("../scripts/robinhood-wallet-server.ts");
  const { sendReviewedDeployment } = await import("../scripts/robinhood-wallet.mjs");
  const evm = await startRobinhoodEvm(4663);
  let session;
  try {
    const [sender, operator] = evm.accounts;
    const plan = await deploymentPlan(evm.client, { chain: 4663, sender, operator });
    let reported;
    session = await startDeploymentWallet(plan, (hash) => {
      reported = hash;
    });
    const origin = new URL(session.url).origin;
    const page = await fetch(session.url);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal((await fetch(origin + "/plan.json")).status, 404);
    const post = (from, hash) =>
      fetch(session.url + "submitted", {
        method: "POST",
        headers: { origin: from, "content-type": "application/json" },
        body: JSON.stringify({ hash }),
      });
    assert.equal((await post("https://other.example", ref())).status, 403);
    const config = await (await fetch(session.url + "plan.json")).json();
    let sent = 0;
    const provider = {
      request: async ({ method, params }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [sender];
        if (method === "eth_sendTransaction") {
          sent++;
          // The SDK hands the wallet the creation bytes the user reviewed. The
          // disposable node's wallet simulates the user's confirmed broadcast.
          assert.deepEqual(params, [plan.transaction]);
        }
        return evm.client.request({ method, params });
      },
    };
    await assert.rejects(sendReviewedDeployment(provider, config), /identity changed/);
    assert.equal(sent, 0); // chain ID alone cannot authorize a different genesis.
    const localGenesis = (await evm.client.getBlock({ blockNumber: 0n })).hash;
    const hash = await sendReviewedDeployment(provider, {
      ...config,
      network: { ...config.network, genesisHash: localGenesis },
    });
    assert.equal(sent, 1);
    assert.equal((await evm.client.waitForTransactionReceipt({ hash })).status, "success");
    assert.equal((await post(origin, hash)).status, 204);
    assert.equal(reported, hash);
    assert.equal((await post(origin, ref())).status, 400);
    await assert.rejects(
      sendReviewedDeployment(provider, {
        ...config,
        network: { ...config.network, genesisHash: localGenesis },
      }),
      /nonce/,
    );
    assert.equal(sent, 1);
  } finally {
    session?.close();
    evm.stop();
  }
});

test("uncredited public deposits remain refundable without reserving issuance capacity", async () => {
  const evm = await startRobinhoodEvm(4663);
  try {
    const { client, wallet, accounts } = evm;
    const [operator, alice] = accounts;
    const extra = privateKeyToAccount(generatePrivateKey());
    await client.request({ method: "anvil_setBalance", params: [extra.address, toHex(10n ** 18n)] });
    const tx = await wallet.deployContract({
      account: operator,
      chain: null,
      abi: factory.abi,
      bytecode: factory.bytecode,
      args: [operator],
    });
    const factoryReceipt = await client.waitForTransactionReceipt({ hash: tx });
    const address = factoryReceipt.contractAddress;
    const tokenAddress = await client.readContract({ address, abi: factory.abi, functionName: "token" });
    const endpoint = await client.readContract({ address, abi: factory.abi, functionName: "endpoint" });
    const T = { address: tokenAddress, abi: token.abi },
      V = { address: endpoint, abi: vault.abi };
    const read = (contract, functionName, args = []) =>
      client.readContract({ ...contract, functionName, args });
    async function write(account, contract, functionName, args = []) {
      const hash = await wallet.writeContract({ ...contract, account, chain: null, functionName, args });
      const receipt = await client.waitForTransactionReceipt({ hash });
      assert.equal(receipt.status, "success");
    }
    for (const account of accounts.slice(0, 10)) {
      await write(account, T, "faucet");
      if (!isAddressEqual(account, alice)) await write(account, T, "transfer", [alice, 1000n * unit]);
    }
    await write(extra, T, "faucet");
    async function shield(account, owner, units) {
      await write(account, T, "approve", [endpoint, units]);
      const args = [0, owner, ref(), ref(), units];
      const { result: id } = await client.simulateContract({
        ...V,
        account: owner,
        functionName: "request",
        args,
      });
      await write(account, V, "request", args);
      return id;
    }
    const capacity = 10000n * unit,
      small = 1000n * unit;
    const first = await shield(alice, alice, capacity);
    const second = await shield(extra, extra.address, small);
    assert.equal(await read(V, "pendingDeposits"), capacity + small);
    await write(operator, V, "settle", [second, zeroHash, ref(), zeroHash, zeroHash]);
    assert.equal(await read(V, "backing"), small);
    assert.equal(await read(V, "pendingDeposits"), capacity);
    await assert.rejects(
      client.simulateContract({
        ...V,
        account: operator,
        functionName: "settle",
        args: [first, zeroHash, ref(), zeroHash, zeroHash],
      }),
    );
    assert.equal(await read(V, "balanceRef", [alice]), zeroHash);
    await write(alice, V, "cancel", [first]);
    assert.equal(await read(T, "balanceOf", [alice]), capacity);
    assert.equal(await read(T, "balanceOf", [endpoint]), small);
    assert.equal(await read(V, "pendingDeposits"), 0n);
    assert.equal(await read(V, "backing"), small);
  } finally {
    evm.stop();
  }
});
