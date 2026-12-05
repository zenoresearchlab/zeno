import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, after } from "node:test";
import { Buffer } from "node:buffer";
import initialize from "node-seal";

// Resolve the application's own extensionless TypeScript imports in Node's native test runner.
registerHooks({
  resolve(specifier, context, next) {
    if (
      /\/lib\/(auth|engine|gateway|protocol)\//.test(context.parentURL ?? "") &&
      specifier.startsWith(".") &&
      !/\.\w+$/.test(specifier)
    ) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
process.env.ZENO_DB_PATH = ":memory:";
const { createClientKey, createBfvContext, evaluateCiphertexts, checkEnvelope } =
  await import("../lib/engine/bfv.ts");
const { registerEncryptedPair, executeEnginePayload, getEngineAvailability, readEnginePayload } =
  await import("../lib/engine/service.ts");
const {
  engineHistory,
  readEngineExecution,
  encryptedResult,
  getEngineOverview,
  evaluateOnce,
  bindEnginePayload,
  releaseEngineResult,
  listDisclosureRequests,
} = await import("../lib/engine/store.ts");
const { engineContextId } = await import("../lib/engine/types.ts");
const seal = await initialize(),
  client = createClientKey(seal),
  server = createBfvContext(seal);
const alice = "0x0000000000000000000000000000000000000001",
  bob = "0x0000000000000000000000000000000000000002";
function pair(operation = "add") {
  return {
    payloadId: crypto.randomUUID(),
    contextId: engineContextId,
    keyId: client.id,
    operation,
    recipient: alice,
    inputs: [
      Buffer.from(client.encrypt(17)).toString("base64"),
      Buffer.from(client.encrypt(25)).toString("base64"),
    ],
  };
}
after(() => {
  client.dispose();
  server.delete();
});

test("Microsoft SEAL evaluates randomized client ciphertexts with only public BFV parameters", async () => {
  assert.ok(await getEngineAvailability());
  assert.notDeepEqual(client.encrypt(42), client.encrypt(42));
  for (const [op, a, b, expected] of [
    ["add", 17, 25, 42],
    ["subtract", 0, 255, -255],
    ["multiply", 255, 255, 65025],
    ["multiply", 0, 128, 0],
  ]) {
    const output = evaluateCiphertexts(seal, server, op, client.encrypt(a), client.encrypt(b));
    assert.equal(client.decrypt(output, op), expected);
  }
  for (const value of [-1, 256, 0.2, NaN]) assert.throws(() => client.encrypt(value), /0 through 255/);
});

test("designated wallet registers ciphertexts, binds a single message and reads its encrypted result", async () => {
  const data = pair(),
    message = crypto.randomUUID();
  await assert.rejects(registerEncryptedPair(bob, data));
  const prepared = await registerEncryptedPair(alice, data);
  assert.equal((await registerEncryptedPair(alice, data)).commitment, prepared.commitment);
  assert.equal(readEnginePayload(alice, data.payloadId).commitment, prepared.commitment);
  assert.equal(readEnginePayload(bob, data.payloadId), undefined);
  assert.equal(
    engineHistory(alice).ciphertexts.some((c) => c.ref.includes("sha256:") && c.bytes === 131185),
    true,
  );
  const references = readEnginePayload(alice, data.payloadId).inputRefs;
  const inspect = () => engineHistory(alice).ciphertexts.filter((ct) => references.includes(ct.ref));
  assert.ok(inspect().every((ct) => ct.receiver === null && ct.messageId === null));
  await assert.rejects(executeEnginePayload(bob, data.payloadId, message));
  bindEnginePayload(alice, data.payloadId, message);
  assert.ok(inspect().every((ct) => ct.receiver === null && ct.messageId === message));
  const { upsertMessage } = await import("../lib/gateway/store.ts");
  const receiver = "0x0000000000000000000000000000000000000abC";
  upsertMessage({ id: message, payloadId: data.payloadId, owner: alice, receiver });
  assert.deepEqual(inspect().map((ct) => ct.receiver), [receiver, receiver]);
  await assert.rejects(executeEnginePayload(alice, data.payloadId), /bound/);
  const job = await executeEnginePayload(alice, data.payloadId, message);
  assert.equal(job.status, "completed");
  assert.match(job.outputDigest, /^0x[0-9a-f]{64}$/);
  assert.equal(engineHistory(alice).ciphertexts.find((ct) => ct.ref === job.outputRef).receiver, receiver);
  const retried = await executeEnginePayload(alice, data.payloadId, message);
  assert.equal(retried.id, job.id);
  await assert.rejects(executeEnginePayload(alice, data.payloadId, "other"), /already bound/);
  assert.throws(() => encryptedResult(bob, job.id));
  assert.throws(() => encryptedResult(alice, job.id));
  assert.throws(() => releaseEngineResult(alice, data.payloadId, message, "0x0000"), /does not match/);
  releaseEngineResult(alice, data.payloadId, message, job.outputDigest);
  assert.equal(client.decrypt(Buffer.from(encryptedResult(alice, job.id).ciphertext, "base64"), "add"), 42);
  assert.equal(listDisclosureRequests(alice)[0].messageId, message);
  assert.equal(listDisclosureRequests(bob).length, 0);
  assert.equal(engineHistory(bob).ciphertexts.length, 0);
  assert.ok(engineHistory(alice).executions.find((row) => row.id === job.id && row.durationMs >= 0));
  assert.ok(getEngineOverview(alice).activity.find((row) => row.id === job.id));
  assert.equal(getEngineOverview(bob).executions, 0);
});

test("reject malformed inputs, unexpected plaintext fields, unsupported context and compression before evaluation", async () => {
  const data = pair();
  for (const patch of [
    { contextId: "other" },
    { inputs: ["plain", "42"] },
    { secretKey: "invalid" },
    { operation: "lt" },
    { keyId: "bad" },
  ]) {
    await assert.rejects(registerEncryptedPair(alice, { ...data, ...patch }));
  }
  const compressed = Buffer.from(data.inputs[0], "base64");
  compressed[5] = 1;
  assert.throws(() => checkEnvelope(compressed, 2), /serialization/);
  await assert.rejects(
    registerEncryptedPair(alice, { ...data, inputs: [compressed.toString("base64"), data.inputs[1]] }),
  );
  const badContext = Buffer.from(data.inputs[0], "base64");
  badContext[16] ^= 255;
  await assert.rejects(
    registerEncryptedPair(alice, { ...data, inputs: [badContext.toString("base64"), data.inputs[1]] }),
  );
});

test("failed evaluations create a durable failed record without disclosing a result", async () => {
  const data = pair();
  await registerEncryptedPair(alice, data);
  const failed = evaluateOnce(alice, data.payloadId, null, () => {
    throw new Error("Unavailable");
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed.outputRef, null);
  assert.throws(() => encryptedResult(alice, failed.id));
  assert.equal((await executeEnginePayload(alice, data.payloadId)).id, failed.id);
});

test("an older routed execution remains accessible by ID only to its owner", async () => {
  const owner = "0x0000000000000000000000000000000000000003";
  const data = { ...pair(), recipient: owner };
  await registerEncryptedPair(owner, data);
  const message = crypto.randomUUID();
  bindEnginePayload(owner, data.payloadId, message);
  const oldest = await executeEnginePayload(owner, data.payloadId, message);

  // Populate later metadata without repeating 100 unrelated cryptographic computations.
  const { getProtocolDb } = await import("../lib/protocol/db.ts");
  const db = getProtocolDb();
  const insertPayload = db.prepare(`INSERT INTO engine_payload
    SELECT ?, owner, operation, key_id, commitment, a_ref, b_ref, X'', X'', ? FROM engine_payload WHERE id=?`);
  const insertJob = db.prepare(`INSERT INTO engine_job(id,payload_id,status,at) VALUES(?,?,'failed',?)`);
  const latest = new Date(Date.parse(oldest.at) + 1000).toISOString();
  for (let i = 0; i < 100; i++) {
    const payload = crypto.randomUUID();
    insertPayload.run(payload, latest, data.payloadId);
    insertJob.run(crypto.randomUUID(), payload, latest);
  }
  const page = engineHistory(owner);
  assert.equal(page.executions.length, 100);
  assert.ok(page.executions.every((job) => job.id !== oldest.id));
  assert.deepEqual(readEngineExecution(owner, oldest.id), oldest);
  assert.throws(() => readEngineExecution(bob, oldest.id), { status: 404 });
  assert.throws(() => readEngineExecution(owner, crypto.randomUUID()), { status: 404 });
});
