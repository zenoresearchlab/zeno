import type { Operation } from "./model";

export interface ProtectedComputeRequest { operation: Operation; ciphertexts: readonly Uint8Array[]; policyHash: string; }
export interface ConfidentialComputeAdapter {
  mode: "cryptographic";
  execute(request: ProtectedComputeRequest, signal: AbortSignal): Promise<{ ciphertext: Uint8Array; attestation?: string }>;
}
export interface SimulationAdapter {
  mode: "simulation";
  execute(operation: Operation, exampleInputs: string[], signal: AbortSignal): Promise<{ value: string }>;
}
export function calculateExample(operation: Operation, inputs: string[]): string {
  const expected = operation === "average" ? 3 : 2;
  if (operation === "inference") throw new Error("No inference adapter is available.");
  if (inputs.length !== expected || inputs.some(input => !input.trim())) throw new Error("Every example input is required.");
  const numbers = inputs.map(Number);
  if (numbers.some(number => !Number.isSafeInteger(number) || Math.abs(number) > 1_000_000)) throw new Error("Use example integers between −1,000,000 and 1,000,000.");
  const [a, b] = numbers;
  if (operation === "compare") return a === b ? "Equal" : a > b ? "A is greater than B" : "A is less than B";
  if (operation === "threshold") return a >= b ? "Condition met" : "Condition not met";
  const result = operation === "add" ? a + b : operation === "subtract" ? a - b : operation === "multiply" ? a * b : numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
  return String(Number(result.toFixed(6)));
}
export const localSimulationAdapter: SimulationAdapter = {
  mode: "simulation",
  async execute(operation, inputs, signal) {
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException("Cancelled", "AbortError")); return; }
      const cancel = () => { clearTimeout(timer); reject(new DOMException("Cancelled", "AbortError")); };
      const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, 60);
      signal.addEventListener("abort", cancel, { once: true });
    });
    signal.throwIfAborted();
    return { value: calculateExample(operation, inputs) };
  },
};
