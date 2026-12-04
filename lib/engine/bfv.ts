import type { SEALLibrary } from "node-seal/implementation/seal";
import type { Context } from "node-seal/implementation/context";
import type { EngineOperation } from "./types";
import { checkEnvelope } from "@zenoresearchlab/sdk/engine/bfv";

export { checkEnvelope, createBfvContext, createClientKey } from "@zenoresearchlab/sdk/engine/bfv";

export function hasValidInputs(seal: SEALLibrary, context: Context, bytes: Uint8Array) {
  checkEnvelope(bytes, 2);
  const value = seal.CipherText();
  try {
    value.loadArray(context, bytes);
    if (value.isTransparent) throw new Error("A sealed input is required.");
  } finally {
    value.delete();
  }
}

export function evaluateCiphertexts(
  seal: SEALLibrary,
  context: Context,
  operation: EngineOperation,
  a: Uint8Array,
  b: Uint8Array,
): Uint8Array {
  checkEnvelope(a, 2);
  checkEnvelope(b, 2);
  const left = seal.CipherText(),
    right = seal.CipherText(),
    result = seal.CipherText(),
    evaluator = seal.Evaluator(context);
  try {
    left.loadArray(context, a);
    right.loadArray(context, b);
    switch (operation) {
      case "add":
        evaluator.add(left, right, result);
        break;
      case "subtract":
        evaluator.sub(left, right, result);
        break;
      case "multiply":
        evaluator.multiply(left, right, result);
        break;
    }
    return result.saveArray(seal.ComprModeType.none);
  } finally {
    evaluator.delete();
    result.delete();
    right.delete();
    left.delete();
  }
}
