export type Backend = "FHE" | "ZKP" | "MPC";
export type Operation = "add" | "subtract" | "multiply" | "compare" | "threshold" | "average" | "inference";
export type JobState = "Draft" | "Queued" | "Processing" | "Completed" | "Failed" | "Cancelled";
export type Policy = {
  id: string; name: string; kind: "compute" | "verify" | "collaborate" | "inference";
  operation: Operation; inputSchema: string; confidentiality: "strict" | "distributed";
  disclosure: "authorized" | "public-result"; recipient: string;
  environment: "simulation" | "remote"; registerOnChain: boolean; budget: string;
  hash: string; createdAt: string;
};
export type Job = {
  id: string; operation: Operation; backend: Backend; status: JobState; mode: "simulation";
  createdAt: string; completedAt?: string; durationMs?: number; policyId: string | null;
  policyHash: string | null; chainId: number; logs: string[];
};
export type Receipt = {
  schemaVersion: 1; kind: "zeno.simulation-receipt"; id: string; jobId: string;
  owner: string | null; operation: Operation; backend: Backend; policyHash: string | null;
  inputCommitment: null; outputCommitment: null; executedAt: string; status: "Completed";
  attestation: null; cryptographicProof: null; chainId: number; transactionHash: null;
  assurance: "local-simulation-record"; digest: string;
};
export type ProofArtifact = {
  schemaVersion: 1; kind: "zeno.simulated-proof"; id: string; template: "threshold";
  publicSignals: { threshold: number; conditionMet: boolean }; circuitId: null;
  proof: null; transactionHash: null; createdAt: string; digest: string;
};
export type WorkspaceData = { version: 1; policies: Policy[]; jobs: Job[]; receipts: Receipt[] };
export const emptyWorkspace: WorkspaceData = { version: 1, policies: [], jobs: [], receipts: [] };
export const operationNames: Record<Operation, string> = {
  add: "Addition", subtract: "Subtraction", multiply: "Multiplication", compare: "Comparison",
  threshold: "Threshold evaluation", average: "Joint average", inference: "Confidential inference",
};
export const modules = [
  { path: "", label: "Overview", group: "Workspace", icon: "overview", status: "" },
  { path: "engine", label: "Policy builder", group: "Workspace", icon: "engine", status: "Local" },
  { path: "compute", label: "Compute", group: "Workspace", icon: "compute", status: "Sim" },
  { path: "proofs", label: "Proofs", group: "Workspace", icon: "proofs", status: "Sim" },
  { path: "receipts", label: "Execution Receipts", group: "Workspace", icon: "receipts", status: "Local" },
  { path: "assets", label: "Assets", group: "Application examples", icon: "assets", status: "Reads + drafts" },
  { path: "payments", label: "Payments", group: "Application examples", icon: "payments", status: "Drafts" },
  { path: "markets", label: "Markets", group: "Application examples", icon: "markets", status: "Concept" },
  { path: "ai", label: "Text classifier", group: "Application examples", icon: "ai", status: "Local" },
  { path: "playground", label: "Playground", group: "Developer", icon: "playground", status: "Sim" },
  { path: "api-keys", label: "API Keys", group: "Developer", icon: "keys", status: "Unavailable" },
  { path: "documentation", label: "Documentation", group: "Developer", icon: "docs", status: "" },
  { path: "settings/network", label: "Network", group: "Settings", icon: "network", status: "" },
  { path: "settings/security", label: "Security", group: "Settings", icon: "security", status: "" },
  { path: "settings/preferences", label: "Preferences", group: "Settings", icon: "settings", status: "" },
] as const;
export type ModulePath = typeof modules[number]["path"];
