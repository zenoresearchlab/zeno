import type { SEALLibrary } from "node-seal/implementation/seal";
import type { Context } from "node-seal/implementation/context";
import { evaluateCiphertexts } from "../engine/bfv";

// This module, shared with the policy verifier, has no key or decryption API.
export function evaluateAssetDelta(
  seal: SEALLibrary,
  context: Context,
  previous: string,
  amount: string,
  direction: "credit" | "debit",
) {
  return Buffer.from(
    evaluateCiphertexts(
      seal,
      context,
      direction === "credit" ? "add" : "subtract",
      Buffer.from(previous, "base64"),
      Buffer.from(amount, "base64"),
    ),
  ).toString("base64");
}
