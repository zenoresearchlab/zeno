import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseAbiParameters,
  stringToHex,
  toHex,
  zeroAddress,
} from "viem";
import { assetClient, assetUnits } from "../lib/sdk/assets.ts";
import { computeAssetRequestId } from "../lib/assets/domain.ts";
import { checkAssetAdmission, readAssetAdmissionPolicy } from "../lib/assets/admission-policy.ts";
import { mockAssetStatus } from "../lib/protocol/capabilities.ts";

const addr = (n) => "0x" + n.toString(16).padStart(40, "0");
const bytes32 = (n) => "0x" + n.toString(16).padStart(64, "0");
const state = {
  available: true,
  chain: 31337,
  wallet: addr(1),
  token: addr(2),
  canonical: addr(3),
  satellite: addr(4),
  maxUnits: "10000000000",
};
const units = assetUnits("2.500001"),
  nonce = bytes32(5),
  cipher = bytes32(6);
const op = {
  kind: "shield",
  owner: state.wallet,
  recipient: state.wallet,
  chain: state.chain,
  id: computeAssetRequestId(state, state.chain, state.wallet, 0, state.wallet, nonce, cipher, units),
};
const abi = parseAbi([
  "function approve(address spender,uint256 value)",
  "function request(uint8 action,address recipient,bytes32 nonce,bytes32 cipher,uint256 publicAmount)",
  "function cancel(bytes32 id)",
  "function faucet()",
]);
function quote(name, args, to) {
  return {
    feeWei: "100",
    transaction: { from: state.wallet, to, data: encodeFunctionData({ abi, functionName: name, args }) },
  };
}
function signer(chain = 31337) {
  const submitted = [];
  return {
    submitted,
    request: async ({ method, params }) => {
      if (method === "eth_chainId") return toHex(chain);
      if (method === "eth_accounts") return [state.wallet];
      if (method === "eth_sendTransaction") {
        submitted.push(params[0]);
        return bytes32(7);
      }
      throw Error("Unsupported RPC call in signing test");
    },
  };
}

test("asset SDK preserves all six decimal places and requires the reviewed exact approval", async () => {
  assert.equal(units, 2500001n);
  assert.throws(() => assetUnits("2.5000001"));
  const wallet = signer();
  const reviewed = quote("approve", [state.canonical, units], state.token);
  await assert.rejects(assetClient.sign(wallet, state, reviewed, "approve", op, "2.500000"));
  assert.equal(wallet.submitted.length, 0);
  assert.equal(await assetClient.sign(wallet, state, reviewed, "approve", op, "2.500001"), bytes32(7));
});
test("admission limits use exact base units and apply when signing a previously reviewed deposit", async () => {
  const wallet = signer();
  const constrained = { ...state, deployment: bytes32(1), admission: { mode: "open", maxShieldUnits: String(units - 1n) } };
  const approval = quote("approve", [state.canonical, units], state.token);
  const deposit = quote("request", [0, state.wallet, nonce, cipher, units], state.canonical);
  await assert.rejects(assetClient.prepare(constrained, { kind: "shield", amount: "2.500001" }), /Shield limit/);
  await assert.rejects(assetClient.sign(wallet, constrained, approval, "approve", op, "2.500001"), /Shield limit/);
  await assert.rejects(assetClient.sign(wallet, constrained, deposit, "request", op, "2.500001"), /Shield limit/);
  const paused = { ...state, admission: { mode: "exit-only", maxShieldUnits: state.maxUnits } };
  await assert.rejects(assetClient.sign(wallet, paused, approval, "approve", op, "2.500001"), /paused/);
  assert.deepEqual(wallet.submitted, []);
  constrained.admission.maxShieldUnits = String(units);
  assert.equal(await assetClient.sign(wallet, constrained, deposit, "request", op, "2.500001"), bytes32(7));
});

test("asset SDK reconstructs the original domain and encrypted reference before requesting a wallet transaction", async () => {
  const reviewed = quote("request", [0, state.wallet, nonce, cipher, units], state.canonical);
  const wallet = signer();
  await assert.rejects(
    assetClient.sign(wallet, state, reviewed, "request", { ...op, id: bytes32(9) }, "2.500001"),
  );
  await assert.rejects(assetClient.sign(wallet, state, reviewed, "request", op, "2.52"));
  assert.equal(wallet.submitted.length, 0);
  await assetClient.sign(wallet, state, reviewed, "request", op, "2.500001");
  assert.deepEqual(wallet.submitted, [{ ...reviewed.transaction, chainId: toHex(state.chain) }]);
});

test("invalid admission settings close new risk and preserve returns to the same wallet", t => {
  const mode = process.env.ZENO_ASSET_ADMISSION_MODE;
  const cap = process.env.ZENO_ASSET_MAX_SHIELD_UNITS;
  t.after(() => {
    if (mode === undefined) delete process.env.ZENO_ASSET_ADMISSION_MODE;
    else process.env.ZENO_ASSET_ADMISSION_MODE = mode;
    if (cap === undefined) delete process.env.ZENO_ASSET_MAX_SHIELD_UNITS;
    else process.env.ZENO_ASSET_MAX_SHIELD_UNITS = cap;
  });
  process.env.ZENO_ASSET_ADMISSION_MODE = "misconfigured";
  process.env.ZENO_ASSET_MAX_SHIELD_UNITS = "1.00";
  const policy = readAssetAdmissionPolicy();
  assert.deepEqual(policy, { mode: "exit-only", maxShieldUnits: "0" });
  assert.doesNotThrow(() => checkAssetAdmission(policy, "bridge", false, true, 0n));
  assert.doesNotThrow(() => checkAssetAdmission(policy, "unshield", true, true, 1n));
  assert.throws(() => checkAssetAdmission(policy, "bridge", false, false, 0n), /paused/);
});

test("mock asset status follows the verified installation on each supported chain", () => {
  for (const [chain, expected] of [[31337, "Local Only"], [31338, "Local Only"], [46630, "Testnet"], [4663, "Available"], [1, "Unavailable"]]) {
    assert.equal(mockAssetStatus({ ...state, chain }), expected);
    assert.equal(mockAssetStatus({ ...state, chain, available: false }), "Unavailable");
  }
});

test("paused settlement permits only an owner's reviewed cancellation on a verified source deployment", async () => {
  const paused = { ...state, deployment: bytes32(8), available: false };
  const pending = { ...op, status: "pending", sourceTx: bytes32(10), settlementTx: null };
  const wallet = signer();
  const cancellation = quote("cancel", [pending.id], state.canonical);
  const sign = (snapshot, review, request) => assetClient.sign(wallet, snapshot, review, "cancel", request);
  for (const change of [
    { owner: addr(19) },
    { chain: 4663 },
    { sourceTx: null },
    { settlementTx: bytes32(12) },
    { status: "awaiting wallet" },
    { status: "completed" },
    { status: "cancelled" },
  ]) {
    await assert.rejects(sign(paused, cancellation, { ...pending, ...change }));
  }
  await assert.rejects(sign({ ...paused, deployment: null }, cancellation, pending));
  await assert.rejects(sign(paused, quote("cancel", [bytes32(19)], state.canonical), pending));
  for (const change of [
    { to: state.token },
    { from: addr(19) },
    { value: "0x1" },
    { data: cancellation.transaction.data + "00" },
  ]) {
    const modified = { ...cancellation, transaction: { ...cancellation.transaction, ...change } };
    await assert.rejects(sign(paused, modified, pending));
  }
  await assert.rejects(assetClient.sign(signer(4663), paused, cancellation, "cancel", pending));
  for (const [stage, args, to] of [
    ["faucet", [], state.token],
    ["approve", [state.canonical, units], state.token],
    ["request", [0, state.wallet, nonce, cipher, units], state.canonical],
  ]) {
    await assert.rejects(assetClient.sign(wallet, paused, quote(stage, args, to), stage, op, "2.500001"));
  }
  assert.equal(wallet.submitted.length, 0);
  for (const status of ["pending", "failed"]) {
    assert.equal(await sign(paused, cancellation, { ...pending, status }), bytes32(7));
  }
  assert.equal(wallet.submitted.length, 2);
});

for (const chain of [4663, 46630]) {
  test(`asset SDK signs same-chain mock asset requests on Robinhood ${chain} only for its verified domain`, async () => {
    const active = {
      ...state,
      chain,
      canonicalChain: chain,
      bridgeChain: null,
      satellite: null,
      deployment: bytes32(8),
    };
    const id = keccak256(
      encodeAbiParameters(
        parseAbiParameters(
          "bytes32,uint256,address,uint256,address,address,address,uint8,address,bytes32,bytes32,uint256",
        ),
        [
          keccak256(stringToHex("zeno:confidential-asset:v1")),
          BigInt(chain),
          state.canonical,
          0n,
          zeroAddress,
          state.token,
          state.wallet,
          1,
          addr(77),
          nonce,
          cipher,
          0n,
        ],
      ),
    );
    const send = { kind: "send", chain, destination: chain, owner: state.wallet, recipient: addr(77), id };
    const request = quote("request", [1, send.recipient, nonce, cipher, 0n], state.canonical);
    const wallet = signer(chain);
    assert.equal(await assetClient.sign(wallet, active, request, "request", send), bytes32(7));
    assert.equal(wallet.submitted[0].chainId, toHex(chain));
    await assert.rejects(assetClient.sign(signer(31337), active, request, "request", send));
    await assert.rejects(assetClient.sign(wallet, active, request, "request", { ...send, id: op.id }));
    await assert.rejects(
      assetClient.prepare(active, { kind: "bridge", amount: "1", recipient: addr(77) }),
      /bridge/,
    );
    const bridge = {
      ...send,
      kind: "bridge",
      id: computeAssetRequestId(active, chain, state.wallet, 2, send.recipient, nonce, cipher, 0n),
    };
    await assert.rejects(
      assetClient.sign(
        wallet,
        active,
        quote("request", [2, send.recipient, nonce, cipher, 0n], state.canonical),
        "request",
        bridge,
      ),
    );
    assert.equal(wallet.submitted.length, 1);
  });
}

test("manual operator settlement signs only the reviewed public vault call and bounded gas fee", async () => {
  const operator = state.wallet,
    chain = 4663;
  const active = {
    ...state,
    chain,
    operatorWallet: operator,
    canonicalChain: chain,
    bridgeChain: null,
    satellite: null,
  };
  const request = {
    id: bytes32(81),
    kind: "send",
    chain,
    destination: chain,
    status: "pending",
    owner: addr(15),
    recipient: addr(23),
    sourceTx: bytes32(10),
    settlementTx: null,
  };
  const settleAbi = parseAbi(["function settle(bytes32,bytes32,bytes32,bytes32,bytes32)"]);
  const dataFor = (id, recipientState = bytes32(22)) =>
    encodeFunctionData({
      abi: settleAbi,
      functionName: "settle",
      args: [id, bytes32(1), bytes32(21), bytes32(0), recipientState],
    });
  const tx = {
    from: operator,
    to: state.canonical,
    data: dataFor(request.id),
    chainId: toHex(chain),
    gas: "0x64",
    gasPrice: "0x3",
    value: "0x0",
  };
  const q = { transaction: tx, feeWei: "300" };
  const wallet = signer(chain),
    rpc = wallet.request;
  let simulated = 0;
  wallet.request = async (message) => {
    if (message.method === "eth_call") {
      simulated++;
      assert.equal(message.params[0].data, tx.data);
      return "0x";
    }
    if (message.method === "eth_getTransactionCount") return "0x7";
    return rpc(message);
  };
  const sign = (s = active, quote = q, op = request) => assetClient.signSettlement(wallet, s, quote, op);
  await assert.rejects(sign({ ...active, operatorWallet: addr(77) }));
  await assert.rejects(sign({ ...active, chain: 31337 }));
  await assert.rejects(sign(active, q, { ...request, sourceTx: null }));
  await assert.rejects(sign(active, q, { ...request, status: "completed" }));
  await assert.rejects(sign(active, { ...q, feeWei: "299" }));
  for (const change of [
    { from: addr(15) },
    { to: addr(7) },
    { data: dataFor(bytes32(86)) },
    { value: "0x1" },
    { chainId: "0xb626" },
    { nonce: "0x6" },
    { maxFeePerGas: "0x986" },
    { data: dataFor(request.id, bytes32(0)) },
  ]) {
    await assert.rejects(sign(active, { ...q, transaction: { ...tx, ...change } }));
  }
  assert.equal(wallet.submitted.length, 0);
  assert.equal(simulated, 0);
  const hash = await sign(active, { ...q, transaction: { ...tx, nonce: "0x7" } });
  assert.equal(simulated, 1);
  assert.equal(hash, bytes32(7));
  assert.deepEqual(wallet.submitted[0], { ...tx, nonce: "0x7" });
  await assert.rejects(assetClient.signSettlement(signer(46630), active, q, request));
});
