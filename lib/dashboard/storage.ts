import { emptyWorkspace, operationNames, type Job, type Policy, type Receipt, type WorkspaceData } from "./model";

const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === "string" && value.length <= 10_000;
const date = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
const hash = (value: unknown): value is string => typeof value === "string" && /^0x[0-9a-f]{64}$/.test(value);
const operation = (value: unknown): boolean => typeof value === "string" && Object.hasOwn(operationNames, value);
const backend = (value: unknown): boolean => ["FHE", "ZKP", "MPC"].includes(String(value));
function select(value: Record<string, unknown>, keys: string[]) { return Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]])); }

export function restoreWorkspace(value: unknown): WorkspaceData {
  if (!object(value) || value.version !== 1 || !Array.isArray(value.policies) || !Array.isArray(value.jobs) || !Array.isArray(value.receipts)) return emptyWorkspace;
  const policies = value.policies.filter(item => object(item) && text(item.id) && text(item.name) && text(item.inputSchema) && hash(item.hash) && date(item.createdAt) && ["compute", "verify", "collaborate", "inference"].includes(String(item.kind)) && operation(item.operation) && ["strict", "distributed"].includes(String(item.confidentiality)) && ["authorized", "public-result"].includes(String(item.disclosure)) && text(item.recipient) && ["simulation", "remote"].includes(String(item.environment)) && typeof item.registerOnChain === "boolean" && text(item.budget)).slice(0, 100).map(item => select(item, ["id", "name", "kind", "operation", "inputSchema", "confidentiality", "disclosure", "recipient", "environment", "registerOnChain", "budget", "hash", "createdAt"]) as Policy);
  const jobs = value.jobs.filter(item => object(item) && text(item.id) && operation(item.operation) && backend(item.backend) && ["Draft", "Queued", "Processing", "Completed", "Failed", "Cancelled"].includes(String(item.status)) && item.mode === "simulation" && date(item.createdAt) && Number.isSafeInteger(item.chainId) && Array.isArray(item.logs) && item.logs.every(text) && (item.policyId === null || text(item.policyId)) && (item.policyHash === null || hash(item.policyHash))).slice(0, 250).map(item => {
    const job = select(item, ["id", "operation", "backend", "status", "mode","createdAt", "completedAt", "durationMs", "policyId", "policyHash", "chainId", "logs"]) as Job;
    if (job.completedAt && !date(job.completedAt)) delete job.completedAt;
    if (job.durationMs !== undefined && (!Number.isFinite(job.durationMs) || job.durationMs < 0)) delete job.durationMs;
    return ["Queued", "Processing"].includes(job.status) ? { ...job, status: "Cancelled" as const, logs: [...job.logs, "Local session ended before completion."] } : job;
  });
  const receipts = value.receipts.filter(item => object(item) && item.schemaVersion === 1 && item.kind === "zeno.simulation-receipt" && text(item.id) && text(item.jobId) && date(item.executedAt) && operation(item.operation) && backend(item.backend) && item.status === "Completed" && Number.isSafeInteger(item.chainId) && hash(item.digest) && (item.owner === null || text(item.owner)) && (item.policyHash === null || hash(item.policyHash)) && item.inputCommitment === null && item.outputCommitment === null && item.transactionHash === null && item.attestation === null && item.cryptographicProof === null && item.assurance === "local-simulation-record").slice(0, 250).map(item => select(item, ["schemaVersion", "kind", "id", "jobId", "owner", "operation", "backend", "policyHash", "inputCommitment", "outputCommitment", "executedAt", "status", "attestation", "cryptographicProof", "chainId", "transactionHash", "assurance", "digest"]) as Receipt);
  return { version: 1, policies, jobs, receipts };
}
