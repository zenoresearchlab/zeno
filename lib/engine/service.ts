import { createBfvContext, evaluateCiphertexts, hasValidInputs } from "./bfv";
import { engineContextId, isEngineOperation, type EncryptedPair } from "./types";
import { EngineError, evaluateOnce, inputBytes, savePayload } from "./store";
import { hostedEngineStore } from "./runtime-store";

export { readEnginePayload } from "./store";

async function openService() {
  const { default: initialize } = await import("node-seal");
  const seal = await initialize();
  return { seal, context: createBfvContext(seal) };
}
let instance: ReturnType<typeof openService> | undefined;
function service() {
  instance ??= openService().catch((error) => {
    instance = undefined;
    throw error;
  });
  return instance;
}

export async function getEngineAvailability() {
  try {
    await service();
    return true;
  } catch {
    return false;
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function registerEncryptedPair(owner: string, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new EngineError("Expected a sealed input pair.");
  const p = value as Record<string, unknown>;
  if (
    Object.keys(p).some(
      (k) => !["payloadId", "contextId", "keyId", "operation", "inputs", "recipient"].includes(k),
    ) ||
    p.recipient !== owner.toLowerCase() ||
    typeof p.payloadId !== "string" ||
    !uuid.test(p.payloadId) ||
    p.contextId !== engineContextId ||
    typeof p.keyId !== "string" ||
    !uuid.test(p.keyId) ||
    !isEngineOperation(p.operation) ||
    !Array.isArray(p.inputs) ||
    p.inputs.length !== 2
  )
    throw new EngineError("Unsupported operation, key identifier, or encryption context.");
  const { seal, context } = await service();
  const binaries = p.inputs.map((item: unknown) => {
    if (typeof item !== "string" || item.length !== 174916 || !/^[A-Za-z0-9+/]+={0,2}$/.test(item))
      throw new EngineError("Invalid serialized BFV input.");
    const bytes = Buffer.from(item, "base64");
    try {
      hasValidInputs(seal, context, bytes);
    } catch {
      throw new EngineError("Invalid ciphertext for this BFV context.");
    }
    return bytes;
  });
  const pair = value as EncryptedPair;
  return hostedEngineStore()?.save(owner, pair, binaries[0], binaries[1])
    ?? savePayload(owner, pair, binaries[0], binaries[1]);
}

export async function executeEnginePayload(
  owner: string,
  payloadId: string,
  messageId: string | null = null,
) {
  const { seal, context } = await service();
  const remote = hostedEngineStore();
  if (remote) {
    if (messageId !== null) throw new EngineError("Gateway-bound execution requires the Gateway ledger.", 409);
    const input = await remote.inputs(owner, payloadId);
    if ("execution" in input) return input.execution;
    const start = performance.now();
    let output: Uint8Array | null = null;
    try {
      output = evaluateCiphertexts(seal, context, input.operation, input.left, input.right);
    } catch { /* Record the failed execution without exposing the native error. */ }
    const elapsed = Math.round((performance.now() - start) * 100) / 100;
    return remote.finish(owner, payloadId, input.commitment, output, elapsed);
  }
  return evaluateOnce(owner, payloadId, messageId, (operation) => {
    const [left, right] = inputBytes(owner, payloadId);
    return evaluateCiphertexts(seal, context, operation, left, right);
  });
}
