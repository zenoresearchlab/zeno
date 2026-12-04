import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { createServer } from "node:net";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { toHex, zeroHash, zeroAddress } from "viem";
import { startLocalRoute } from "../scripts/gateway-local.mjs";
import {
  assetAbi,
  tokenAbi,
  verifiedAssetRoute,
  assetEndpoint,
  assetRequestId,
  assetEventTx,
  readCustodyAccounting,
  checkShieldCapacity,
  writeAssetSettlement,
} from "../lib/assets/contracts.ts";

const amount = (tokens) => BigInt(tokens) * 1_000_000n;
// Contract tests exercise the operator's commitment interface; the separate
// full-stack suite produces the actual BFV state for end-to-end accounting.
const ref = () => toHex(randomBytes(32));
async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe("local confidential asset contracts", () => {
  let pair, route, accounts, temp, snapshots;
  before(async () => {
    temp = await mkdtemp(join(tmpdir(), "zeno-asset-contracts-"));
    const sourcePort = await unusedPort();
    let destinationPort = await unusedPort();
    while (destinationPort === sourcePort) destinationPort = await unusedPort();
    process.env.ZENO_LOCAL_CHAINS = "1";
    process.env.ZENO_LOCAL_SOURCE_PORT = String(sourcePort);
    process.env.ZENO_LOCAL_DESTINATION_PORT = String(destinationPort);
    process.env.ZENO_GATEWAY_MANIFEST = join(temp, "route.json");
    pair = await startLocalRoute({ sourcePort, destinationPort });
    await writeFile(process.env.ZENO_GATEWAY_MANIFEST, JSON.stringify(pair.route));
    route = await verifiedAssetRoute();
    accounts = await pair.source.wallet.getAddresses();
  });
  after(async () => {
    pair?.stop();
    if (temp) await rm(temp, { recursive: true, force: true });
  });
  beforeEach(async () => {
    snapshots = await Promise.all(
      [pair.source, pair.dest].map((n) => n.client.request({ method: "evm_snapshot" })),
    );
  });
  afterEach(async () => {
    await Promise.all(
      [pair.source, pair.dest].map((n, i) =>
        n.client.request({ method: "evm_revert", params: [snapshots[i]] }),
      ),
    );
  });

  function node(chain) {
    return chain === 31337 ? pair.source : pair.dest;
  }
  const token = () => ({ address: route.assets.token, abi: tokenAbi });
  const asset = (chain) => ({ address: assetEndpoint(route, chain), abi: assetAbi });
  const read = (chain, definition, functionName, args = []) =>
    node(chain).client.readContract({ ...definition, functionName, args });
  async function write(chain, definition, functionName, args, account) {
    const n = node(chain);
    const hash = await n.wallet.writeContract({ ...definition, account, chain: null, functionName, args });
    assert.equal((await n.client.waitForTransactionReceipt({ hash })).status, "success");
    return hash;
  }
  async function rejected(chain, definition, functionName, args, account) {
    await assert.rejects(node(chain).client.simulateContract({ ...definition, account, functionName, args }));
  }
  async function deposit(account) {
    await write(31337, token(), "faucet", [], account);
    await write(31337, token(), "approve", [route.assets.canonical, amount(1000)], account);
  }
  async function request(chain, owner, kind, recipient, value = 0n) {
    const nonce = ref(),
      cipher = ref();
    const id = assetRequestId(route, chain, owner, kind, recipient, nonce, cipher, value);
    const args = [kind, recipient, nonce, cipher, value];
    const hash = await write(chain, asset(chain), "request", args, owner);
    assert.equal(await assetEventTx(route, chain, id, "Requested"), hash);
    return { id, args, cipher, nonce };
  }
  async function settle(chain, id, prevOwner, nextOwner, prevRecipient = zeroHash, nextRecipient = zeroHash) {
    const hash = await write(
      chain,
      asset(chain),
      "settle",
      [id, prevOwner, nextOwner, prevRecipient, nextRecipient],
      accounts[0],
    );
    assert.equal(await assetEventTx(route, chain, id, "Settled"), hash);
  }
  async function shieldThousand(owner) {
    await deposit(owner);
    const shield = await request(31337, owner, 0, owner, amount(1000));
    const committed = ref();
    await settle(31337, shield.id, zeroHash, committed);
    return committed;
  }

  it("accounts for direct donations separately from pending deposits and issued backing", async () => {
    const [, alice] = accounts;
    await deposit(alice);
    await write(31337, token(), "transfer", [route.assets.canonical, 3n], alice);
    const pending = await request(31337, alice, 0, alice, 11n);
    const custody = await readCustodyAccounting(route);
    assert.equal(custody.chain, 31337);
    assert.equal((await pair.source.client.getBlock({ blockNumber: BigInt(custody.blockNumber) })).hash, custody.blockHash);
    assert.equal(custody.escrowUnits, "14");
    assert.equal(custody.backingUnits, "0");
    assert.equal(custody.pendingDepositUnits, "11");
    assert.equal(custody.surplusUnits, "3");
    const headroom = amount(10_000) - 11n;
    assert.equal(custody.shieldHeadroomUnits, headroom.toString());
    checkShieldCapacity(custody, headroom);
    assert.throws(() => checkShieldCapacity(custody, headroom + 1n), /issuance capacity/);

    const tx = await writeAssetSettlement(route, 31337, [pending.id, zeroHash, ref(), zeroHash, zeroHash]);
    assert.equal((await pair.source.client.waitForTransactionReceipt({ hash: tx })).status, "success");
    const credited = await readCustodyAccounting(route);
    assert.equal(credited.pendingDepositUnits, "0");
    assert.equal(credited.backingUnits, "11");
    assert.equal(credited.surplusUnits, "3");
    assert.equal(credited.shieldHeadroomUnits, custody.shieldHeadroomUnits);
  });

  it("escrows exact allowance, supports reclaim before credit, and forbids reuse of a settled request", async () => {
    const alice = accounts[1],
      bob = accounts[2],
      canonical = asset(31337);
    await deposit(alice);
    const pending = await request(31337, alice, 0, alice, amount(500));
    assert.equal(await read(31337, canonical, "pendingDeposits"), amount(500));
    assert.equal(await read(31337, canonical, "backing"), 0n);
    await rejected(31337, canonical, "cancel", [pending.id], bob);
    await write(31337, canonical, "cancel", [pending.id], alice);
    assert.ok(await assetEventTx(route, 31337, pending.id, "Cancelled"));
    assert.equal(await read(31337, token(), "balanceOf", [alice]), amount(1000));
    assert.equal(await read(31337, canonical, "pendingDeposits"), 0n);
    await rejected(31337, canonical, "request", pending.args, alice);
    await rejected(
      31337,
      canonical,
      "settle",
      [pending.id, zeroHash, ref(), zeroHash, zeroHash],
      accounts[0],
    );
    await rejected(31337, canonical, "request", [0, alice, ref(), ref(), amount(501)], alice);
    await write(31337, token(), "approve", [route.assets.canonical, amount(1000)], alice);
    const shield = await request(31337, alice, 0, alice, amount(1000));
    const credited = ref();
    await rejected(31337, canonical, "settle", [shield.id, zeroHash, credited, zeroHash, zeroHash], bob);
    await settle(31337, shield.id, zeroHash, credited);
    assert.equal(await read(31337, canonical, "backing"), amount(1000));
    await rejected(
      31337,
      canonical,
      "settle",
      [shield.id, zeroHash, credited, zeroHash, zeroHash],
      accounts[0],
    );
    await rejected(31337, canonical, "cancel", [shield.id], alice);
    const redeem = await request(31337, alice, 3, alice, amount(1001));
    await rejected(31337, canonical, "settle", [redeem.id, credited, ref(), zeroHash, zeroHash], accounts[0]);
    assert.equal(await read(31337, canonical, "balanceRef", [alice]), credited);
    await write(31337, canonical, "cancel", [redeem.id], alice);
    await rejected(31337, canonical, "request", [3, bob, ref(), ref(), 1n], alice);
    await rejected(31338, asset(31338), "request", [3, alice, ref(), ref(), 1n], alice);
    await rejected(31337, canonical, "request", [1, alice, ref(), ref(), 0n], alice);
    await rejected(31337, canonical, "request", [1, zeroAddress, ref(), ref(), 0n], alice);
  });

  it("commits concurrent sends atomically and rejects stale or reused balance references", async () => {
    const alice = accounts[1],
      bob = accounts[2],
      canonical = asset(31337);
    const initial = await shieldThousand(alice);
    const one = await request(31337, alice, 1, bob);
    const two = await request(31337, alice, 1, bob);
    const nextA = ref(),
      nextB = ref(),
      finalA = ref(),
      finalB = ref();
    await settle(31337, one.id, initial, nextA, zeroHash, nextB);
    await rejected(31337, canonical, "settle", [two.id, initial, finalA, nextB, finalB], accounts[0]);
    // An incorrect recipient version must roll back the sender update too.
    await rejected(31337, canonical, "settle", [two.id, nextA, finalA, zeroHash, finalB], accounts[0]);
    assert.equal(await read(31337, canonical, "balanceRef", [alice]), nextA);
    await rejected(31337, canonical, "settle", [two.id, nextA, initial, nextB, finalB], accounts[0]);
    await settle(31337, two.id, nextA, finalA, nextB, finalB);
  });

  it("binds bridge receipts to pinned domains and processes independently ordered deliveries exactly once", async () => {
    const bob = accounts[2],
      charlie = accounts[3],
      operator = accounts[0],
      dest = asset(31338);
    const start = await shieldThousand(bob);
    const inFlight = await request(31337, bob, 2, charlie);
    const other = await request(31337, bob, 2, charlie);
    const afterFirst = ref(),
      last = ref();
    await settle(31337, inFlight.id, start, afterFirst);
    await settle(31337, other.id, afterFirst, last);
    await rejected(31337, asset(31337), "cancel", [inFlight.id], bob);
    assert.equal(await read(31337, asset(31337), "backing"), amount(1000));
    assert.equal(await assetEventTx(route, 31338, inFlight.id, "BridgeReceived"), null);
    const next = ref(),
      final = ref();
    const args = [other.id, bob, charlie, other.nonce, other.cipher, zeroHash, next];
    await rejected(31338, dest, "receiveBridge", args, bob);
    await rejected(31338, dest, "receiveBridge", [other.id, bob, accounts[5], ...args.slice(3)], operator);
    await rejected(31337, asset(31337), "receiveBridge", args, operator);
    const receipt = await write(31338, dest, "receiveBridge", args, operator);
    assert.equal(await assetEventTx(route, 31338, other.id, "BridgeReceived"), receipt);
    await rejected(31338, dest, "receiveBridge", args, operator);
    await write(
      31338,
      dest,
      "receiveBridge",
      [inFlight.id, bob, charlie, inFlight.nonce, inFlight.cipher, next, final],
      operator,
    );
    assert.equal(await read(31338, dest, "balanceRef", [charlie]), final);
    assert.equal(await read(31337, asset(31337), "backing"), amount(1000));
    await rejected(31337, asset(31337), "request", [2, charlie, ref(), ref(), 1n], bob);
  });

  it("releases the authenticated public redemption once and keeps reserved deposits within the domain cap", async () => {
    const alice = accounts[1],
      canonical = asset(31337);
    const previous = await shieldThousand(alice);
    const redemption = await request(31337, alice, 3, alice, amount(50));
    const next = ref();
    await settle(31337, redemption.id, previous, next);
    await rejected(
      31337,
      canonical,
      "settle",
      [redemption.id, previous, next, zeroHash, zeroHash],
      accounts[0],
    );
    assert.equal(await read(31337, token(), "balanceOf", [alice]), amount(50));
    assert.equal(await read(31337, token(), "balanceOf", [route.assets.canonical]), amount(950));
    assert.equal(await read(31337, canonical, "backing"), amount(950));
    // Fill the remaining capacity with actual escrow. Pending and settled custody count together.
    for (const other of accounts.filter((account) => account !== alice)) {
      await deposit(other);
      await request(31337, other, 0, other, amount(1000));
    }
    await write(31337, token(), "approve", [route.assets.canonical, amount(50)], alice);
    await request(31337, alice, 0, alice, amount(50));
    assert.equal(
      (await read(31337, canonical, "backing")) + (await read(31337, canonical, "pendingDeposits")),
      amount(10_000),
    );
    await assert.rejects(
      pair.source.client.simulateContract({
        ...canonical,
        functionName: "request",
        args: [0, alice, ref(), ref(), 1n],
        account: alice,
      }),
      /custody capacity/,
    );
    assert.equal((await readCustodyAccounting(route)).shieldHeadroomUnits, "0");
    const exit = await request(31337, alice, 3, alice, 1n);
    const exitTx = await writeAssetSettlement(route, 31337, [exit.id, next, ref(), zeroHash, zeroHash]);
    assert.equal((await pair.source.client.waitForTransactionReceipt({ hash: exitTx })).status, "success");
    assert.equal((await readCustodyAccounting(route)).shieldHeadroomUnits, "1");
  });
});
