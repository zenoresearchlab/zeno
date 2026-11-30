// Educational plaintext arithmetic only. No cryptographic operations are performed.
export type DemoOperation = "sum" | "threshold" | "average";
export type TrustPolicy = "authority" | "distributed";
export type DisclosurePolicy = "authorized" | "public";

export const operations = {
  sum: { label: "Add confidential values", backend: "fhe", defaults: ["24", "18"], inputs: ["Value A", "Value B"], resultLabel: "Illustrative sum" },
  threshold: { label: "Verify a threshold", backend: "zkp", defaults: ["25", "18"], inputs: ["Example private value", "Public threshold"], resultLabel: "Illustrative statement outcome" },
  average: { label: "Compute a joint average", backend: "mpc", defaults: ["12", "24", "36"], inputs: ["Participant A", "Participant B", "Participant C"], resultLabel: "Illustrative shared average" },
} as const;

export type DemoConfig = {
  operation: DemoOperation;
  inputs: string[];
  trust: TrustPolicy;
  disclosure: DisclosurePolicy;
};

export type DemoResult = {
  ok: true;
  value: string;
  label: string;
  backend: "fhe" | "zkp" | "mpc";
} | { ok: false; error: string };

export function policyConflict(config: Pick<DemoConfig, "operation" | "trust">): string | null {
  if (config.trust === "distributed" && config.operation !== "average") {
    return "This example requires an individual input holder or decryption authority. It cannot satisfy the distributed-trust policy. Choose a joint average or change the policy.";
  }
  return null;
}

export function simulateWorkflow(config: DemoConfig): DemoResult {
  const conflict = policyConflict(config);
  if (conflict) return { ok: false, error: conflict };
  const operation = operations[config.operation];
  if (config.inputs.length !== operation.inputs.length) {
    return { ok: false, error: "Provide a value for every input in the selected operation." };
  }
  const values = config.inputs.map((value) => value.trim() === "" ? NaN : Number(value));
  if (values.some((value) => !Number.isFinite(value) || Math.abs(value) > 1_000_000)) {
    return { ok: false, error: "Use finite example numbers between −1,000,000 and 1,000,000. All inputs are required." };
  }
  const result = config.operation === "threshold"
    ? (values[0] >= values[1] ? "Condition met" : "Condition not met")
    : String(Number((values.reduce((sum, value) => sum + value, 0) / (config.operation === "average" ? values.length : 1)).toFixed(6)));

  return { ok: true, value: result, label: operation.resultLabel, backend: operation.backend };
}
