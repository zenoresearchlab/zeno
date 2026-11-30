import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const folder = process.env.ZENO_TEST_MODULE_DIR;
assert.ok(folder, "Run this suite with node tests/run-dashboard-tests.mjs");
const { calculateExample, localSimulationAdapter } = require(join(folder, "adapters.js"));
const { evaluatePolicy, newPolicy, schemas, sha256, canonical, policyConfiguration, withDigest, verifyArtifact } = require(join(folder, "policy.js"));
const { restoreWorkspace } = require(join(folder, "storage.js"));
const { checkNetwork, networks } = require(join(folder, "network.js"));

const date = "2026-11-27T00:00:00.000Z";
const policy = { ...newPolicy(), name: "Example workflow", disclosure: "public-result" };
const receiptBody = { schemaVersion: 1, kind: "zeno.simulation-receipt", id: "receipt-example", jobId: "sim-example", owner: null, operation: "add", backend: "FHE", policyHash: null, inputCommitment: null, outputCommitment: null, executedAt: date, status: "Completed", attestation: null, cryptographicProof: null, chainId: 46630, transactionHash: null, assurance: "local-simulation-record" };

test("all computation examples use bounded, explicit local arithmetic", () => {
  assert.equal(calculateExample("add", ["24", "18"]), "42");
  assert.equal(calculateExample("subtract", ["1", "4"]), "-3");
  assert.equal(calculateExample("multiply", ["1000000", "1000000"]), "1000000000000");
  assert.equal(calculateExample("compare", ["5", "5"]), "Equal");
  assert.equal(calculateExample("compare", ["5", "8"]), "A is less than B");
  assert.equal(calculateExample("threshold", ["18", "18"]), "Condition met");
  assert.equal(calculateExample("threshold", ["17", "18"]), "Condition not met");
  assert.equal(calculateExample("average", ["12", "24", "36"]), "24");
  for (const inputs of [["", "1"], ["Infinity", "1"], ["NaN", "1"], ["1.2", "1"], ["1000001", "1"], ["1"], ["1", "2", "3"]]) assert.throws(() => calculateExample("add", inputs));
  assert.throws(() => calculateExample("inference", ["1", "2"]));
});
test("simulation cancellation produces no completed result", async () => {
  const controller = new AbortController();
  const execution = localSimulationAdapter.execute("add", ["1", "2"], controller.signal);
  controller.abort();
  await assert.rejects(execution, error => error.name === "AbortError");
});
test("policy routing never weakens the requested trust model", () => {
  assert.equal(evaluatePolicy(policy).backend, "FHE");
  assert.equal(evaluatePolicy(policy).compatible, true);
  const incompatible = evaluatePolicy({ ...policy, confidentiality: "distributed" });
  assert.equal(incompatible.compatible, false);
  assert.match(incompatible.error, /will not be downgraded/);
  assert.equal(evaluatePolicy({ ...policy, kind: "collaborate", operation: "average", inputSchema: schemas.average, confidentiality: "distributed" }).backend, "MPC");
  assert.equal(evaluatePolicy({ ...policy, kind: "verify", operation: "threshold", inputSchema: schemas.threshold }).backend, "ZKP");
  assert.equal(evaluatePolicy({ ...policy, kind: "inference", operation: "inference", inputSchema: schemas.inference }).compatible, false);
});
test("invalid schema, recipient, operation, and budgets are rejected", () => {
  for (const invalid of [{ inputSchema: "{" }, { inputSchema: '{"secret":"string"}' }, { disclosure: "authorized", recipient: "" }, { recipient: "0x123" }, { kind: "verify" }, { budget: "-1" }, { budget: "Infinity" }, { budget: "" }, { name: "" }]) assert.ok(evaluatePolicy({ ...policy, ...invalid }).error);
});
test("the local adapter honors cancellation and reports plaintext simulation explicitly", async () => {
  assert.equal(localSimulationAdapter.mode, "simulation");
  const stopped = new AbortController(); stopped.abort();
  await assert.rejects(localSimulationAdapter.execute("add", ["1", "2"], stopped.signal), { name: "AbortError" });
  const active = new AbortController();
  const pending = localSimulationAdapter.execute("add", ["1", "2"], active.signal);
  active.abort(); await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(await localSimulationAdapter.execute("add", ["1", "2"], new AbortController().signal), { value: "3" });
});
test("policy hashes use canonical content and change when requirements change", async () => {
  assert.equal(canonical({ b: 2, a: 1 }), canonical({ a: 1, b: 2 }));
  assert.equal(await sha256({ b: 2, a: 1 }), await sha256({ a: 1, b: 2 }));
  assert.notEqual(await sha256(policyConfiguration(policy)), await sha256(policyConfiguration({ ...policy, disclosure: "authorized", recipient: `0x${"1".repeat(40)}` })));
});
test("receipt checksums detect metadata tampering and reject invented cryptographic assurance", async () => {
  const receipt = await withDigest(receiptBody);
  assert.equal(await verifyArtifact(receipt), true);
  assert.equal(await verifyArtifact({ ...receipt, chainId: 4663 }), false);
  assert.equal(await verifyArtifact(await withDigest({ ...receiptBody, cryptographicProof: "not-a-proof" })), false);
  assert.equal(await verifyArtifact(await withDigest({ ...receiptBody, transactionHash: `0x${"1".repeat(64)}` })), false);
  assert.equal(await verifyArtifact(await withDigest({ ...receiptBody, privateInputs: [1, 2] })), false);
  assert.equal(await verifyArtifact(null), false);
});
test("simulated proof artifacts never authenticate an entered balance or contain a private witness", async () => {
  const body = { schemaVersion: 1, kind: "zeno.simulated-proof", id: "example-proof", template: "threshold", publicSignals: { threshold: 18, conditionMet: true }, circuitId: null, proof: null, transactionHash: null, createdAt: date };
  assert.equal(await verifyArtifact(await withDigest(body)), true);
  assert.equal(await verifyArtifact(await withDigest({ ...body, publicSignals: { ...body.publicSignals, privateWitness: 25 } })), false);
  assert.equal(await verifyArtifact(await withDigest({ ...body, proof: "fake" })), false);
  assert.equal(await verifyArtifact(await withDigest({ ...body, template: "financial" })), false);
});
test("storage restoration strips input-like fields and cancels interrupted jobs", async () => {
  const hash = await sha256(policyConfiguration(policy));
  const job = { id: "sim-example", operation: "add", backend: "FHE", status: "Processing", mode: "simulation", createdAt: date, policyId: null, policyHash: null, chainId: 46630, logs: [], privateInputs: [24, 18], result: "42" };
  const restored = restoreWorkspace({ version: 1, policies: [{ ...policy, id: "policy-example", createdAt: date, hash, privateKey: "never-store" }], jobs: [job], receipts: [await withDigest(receiptBody)] });
  assert.equal(restored.jobs[0].status, "Cancelled");
  assert.equal("privateInputs" in restored.jobs[0], false);
  assert.equal("result" in restored.jobs[0], false);
  assert.equal("privateKey" in restored.policies[0], false);
  assert.deepEqual(restoreWorkspace({ version: 1, policies: [], jobs: [{ id: "bad", logs: [] }], receipts: [] }).jobs, []);
  assert.deepEqual(restoreWorkspace({ version: 2 }), { version: 1, policies: [], jobs: [], receipts: [] });
});
test("RPC identity is verified before publishing a block number", async context => {
  const methods = [];
  context.mock.method(globalThis, "fetch", async (_url, options) => {
    const { method } = JSON.parse(options.body); methods.push(method);
    return { ok: true, json: async () => ({ result: method === "eth_chainId" ? networks.testnet.hex : "0x2a" }) };
  });
  const result = await checkNetwork("testnet");
  assert.equal(result.state, "available"); assert.equal(result.block, "42");
  assert.deepEqual(methods, ["eth_chainId", "eth_blockNumber"]);
  methods.length = 0;
  await assert.rejects(checkNetwork("mainnet"), /does not match/);
  assert.deepEqual(methods, ["eth_chainId"]);
});
