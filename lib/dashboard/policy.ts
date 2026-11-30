import type { Backend, Operation, Policy } from "./model";

export const schemas: Record<Operation, string> = {
  add: '{"a":"number","b":"number"}', subtract: '{"a":"number","b":"number"}',
  multiply: '{"a":"number","b":"number"}', compare: '{"a":"number","b":"number"}',
  threshold: '{"value":"number","threshold":"number"}', average: '{"a":"number","b":"number","c":"number"}',
  inference: '{"features":"number[]"}',
};
export function newPolicy(): Policy {
  return { id: "", name: "", kind: "compute", operation: "add", inputSchema: schemas.add,
    confidentiality: "strict", disclosure: "authorized", recipient: "", environment: "simulation",
    registerOnChain: false, budget: "0", hash: "", createdAt: "" };
}
export function evaluatePolicy(policy: Policy): { compatible: boolean; backend: Backend | null; reason: string; assumptions: string; error: string | null } {
  const backend: Backend | null = policy.kind === "inference" ? null : policy.kind === "verify" ? "ZKP" : policy.kind === "collaborate" ? "MPC" : "FHE";
  let error: string | null = null;
  const allowed: Record<Policy["kind"], Operation[]> = { compute: ["add", "subtract", "multiply", "compare", "threshold"], verify: ["threshold"], collaborate: ["average"], inference: ["inference"] };
  if (!policy.name.trim() || policy.name.length > 80) error = "Use an operation name between 1 and 80 characters.";
  else if (!allowed[policy.kind].includes(policy.operation)) error = "This operation is incompatible with the selected operation type.";
  else if (policy.confidentiality === "distributed" && backend !== "MPC") error = "This route cannot meet the distributed trust requirement. Select collaborative computation; confidentiality will not be downgraded.";
  else if (policy.recipient && !/^0x[0-9a-fA-F]{40}$/.test(policy.recipient)) error = "The authorized recipient must be a valid EVM address.";
  else if (policy.disclosure === "authorized" && !policy.recipient) error = "Provide an authorized recipient address or choose public result disclosure.";
  else if (policy.budget.trim() === "" || !Number.isFinite(Number(policy.budget)) || Number(policy.budget) < 0 || Number(policy.budget) > 1_000_000) error = "Use a non-negative maximum budget up to 1,000,000 ETH.";
  else { try { if (canonical(JSON.parse(policy.inputSchema)) !== canonical(JSON.parse(schemas[policy.operation]))) error = "The input schema does not match this supported operation. Use the displayed schema."; } catch { error = "Input schema must be valid JSON."; } }
  return {
    compatible: !error && backend !== null, backend, error,
    reason: backend === "FHE" ? "The selected arithmetic operation calls for computation over encrypted inputs." : backend === "ZKP" ? "A threshold statement calls for proving a condition without publishing its private witness." : backend === "MPC" ? "The workflow requires several participants to contribute inputs to a shared computation." : "Confidential inference has no implemented or validated backend in this workspace.",
    assumptions: backend === "FHE" ? "A supported FHE scheme, a defined decryption authority, key management, and separate execution-integrity guarantees are required." : backend === "ZKP" ? "A defined circuit, proof system, public statement, and verified parameters are required. Input authenticity is a separate requirement." : "A defined participant model, collusion threshold, availability assumptions, and MPC protocol are required.",
  };
}
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
}
export async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return `0x${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}
export function policyConfiguration(policy: Policy) {
  return { name: policy.name.trim(), kind: policy.kind, operation: policy.operation, inputSchema: JSON.parse(policy.inputSchema), confidentiality: policy.confidentiality, disclosure: policy.disclosure, recipient: policy.recipient || null, environment: policy.environment, registerOnChain: policy.registerOnChain, maxBudgetEth: policy.budget };
}
export async function withDigest<T extends object>(value: T): Promise<T & { digest: string }> { return { ...value, digest: await sha256(value) }; }
export async function verifyArtifact(value: unknown): Promise<boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { digest, ...body } = value as Record<string, unknown>;
  if (typeof digest !== "string" || body.schemaVersion !== 1) return false;
  const allowed = body.kind === "zeno.simulation-receipt"
    ? ["schemaVersion", "kind", "id", "jobId", "owner", "operation", "backend", "policyHash", "inputCommitment", "outputCommitment", "executedAt", "status", "attestation", "cryptographicProof", "chainId", "transactionHash", "assurance"]
    : body.kind === "zeno.simulated-proof" ? ["schemaVersion", "kind", "id", "template", "publicSignals", "circuitId", "proof", "transactionHash", "createdAt"] : [];
  if (allowed.length === 0 || Object.keys(body).length !== allowed.length || Object.keys(body).some(key => !allowed.includes(key))) return false;
  if (body.kind === "zeno.simulation-receipt" && (body.inputCommitment !== null || body.outputCommitment !== null || body.attestation !== null || body.cryptographicProof !== null || body.transactionHash !== null || body.assurance !== "local-simulation-record")) return false;
  if (body.kind === "zeno.simulated-proof") {
    if (body.proof !== null || body.circuitId !== null || body.transactionHash !== null || body.template !== "threshold") return false;
    const signals = body.publicSignals as Record<string, unknown> | null;
    if (!signals || typeof signals !== "object" || Object.keys(signals).sort().join(",") !== "conditionMet,threshold" || typeof signals.conditionMet !== "boolean" || !Number.isSafeInteger(signals.threshold) || Math.abs(Number(signals.threshold)) > 1_000_000) return false;
  }
  if (typeof body.id !== "string" || typeof (body.createdAt ?? body.executedAt) !== "string" || !Number.isFinite(Date.parse(String(body.createdAt ?? body.executedAt)))) return false;
  return digest === await sha256(body);
}
export function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
