export const engineContextId = "zeno:bfv:n4096:t20:tc128:v1";
export const engineOperations = {
  add: "Addition",
  subtract: "Subtraction",
  multiply: "Multiplication",
} as const;
export type EngineOperation = keyof typeof engineOperations;

export function isEngineOperation(value: unknown): value is EngineOperation {
  return typeof value === "string" && Object.hasOwn(engineOperations, value);
}

export function inputValue(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 255)
    throw new Error("Enter an integer from 0 through 255.");
  return value;
}

export type EncryptedPair = {
  recipient: string;
  payloadId: string;
  contextId: string;
  keyId: string;
  operation: EngineOperation;
  inputs: [string, string];
};

export type EngineExecution = {
  id: string;
  payloadId: string;
  keyId: string;
  operation: EngineOperation;
  inputRefs: [string, string];
  outputRef: string | null;
  outputDigest: `0x${string}` | null;
  status: "evaluating" | "completed" | "failed";
  durationMs: number | null;
  messageId: string | null;
  at: string;
};

export type CiphertextRecord = {
  ref: string;
  keyId: string;
  kind: "Input A" | "Input B" | "Result";
  bytes: number;
  at: string;
  owner: string;
  messageId: string | null;
  receiver: string | null;
  contextId: string;
};

export type EngineHistory = { executions: EngineExecution[]; ciphertexts: CiphertextRecord[] };
