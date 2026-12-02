"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { emptyWorkspace, type Job, type Policy, type Receipt, type WorkspaceData, type Operation } from "@/lib/dashboard/model";
import { restoreWorkspace } from "@/lib/dashboard/storage";
import { calculateExample, localSimulationAdapter } from "@/lib/dashboard/adapters";
import { evaluatePolicy, policyConfiguration, sha256, withDigest } from "@/lib/dashboard/policy";
import { checkNetwork, initialRpc, networks, type NetworkKey, type RpcStatus } from "@/lib/dashboard/network";

function createAccountStore(owner: string) {
  const key = `zeno.workspace.v1.${owner.toLowerCase()}`;
  let snapshot = emptyWorkspace;
  let loaded = false;
  const listeners = new Set<() => void>();
  function readSnapshot() {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      try { snapshot = restoreWorkspace(JSON.parse(localStorage.getItem(key) ?? "null")); }
      catch { /* Storage may be unavailable in a private browsing context. */ }
    }
    return snapshot;
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }
  function commit(update: (current: WorkspaceData) => WorkspaceData) {
    snapshot = update(readSnapshot());
    let saved = true;
    try { localStorage.setItem(key, JSON.stringify(snapshot)); } catch { saved = false; }
    listeners.forEach(listener => listener());
    return saved;
  }
  return { readSnapshot, subscribe, commit };
}

type AuthenticatedAccount = {
  session: { address: string; chainId: number };
  busy: boolean;
  disconnect(): Promise<void>;
  switchNetwork(id: number): Promise<void>;
};

type Theme = "light" | "dark";
type Workspace = {
  data: WorkspaceData; network: NetworkKey; setNetwork: (network: NetworkKey) => void;
  rpc: RpcStatus; refreshRpc: () => void; theme: Theme; setTheme: (theme: Theme) => void;
  address: string | null; walletChain: number | null; walletBusy: boolean;
  disconnect: () => void; switchWallet: () => Promise<void>;
  savePolicy: (policy: Policy) => Promise<Policy>; deletePolicy: (id: string) => void;
  startJob: (operation: Operation, inputs: string[], policyId: string | null, backend?: "FHE" | "ZKP" | "MPC") => Promise<Job | null>;
  cancelJob: (id: string) => void; saveDraft: (operation: Operation, policyId: string | null) => void;
  results: Record<string, string>; toast: string; notify: (message: string) => void; clearData: () => void;
};
export const WorkspaceContext = createContext<Workspace | null>(null);
const subscribeToHydration = () => () => {};
const clientHydrationSnapshot = () => true;
const serverHydrationSnapshot = () => false;
const emptyResults: Record<string, string> = {};

export function useWorkspace(): Workspace {
  const context = useContext(WorkspaceContext);
  const hydrated = useSyncExternalStore(subscribeToHydration, clientHydrationSnapshot, serverHydrationSnapshot);
  if (!context) throw new Error("Workspace provider missing.");
  if (hydrated) return context;

  // A parent can restore a wallet session or its storage before a streamed
  // consumer hydrates. Each consumer must first read the same snapshot as SSR.
  return {
    ...context, data: emptyWorkspace, network: "testnet", rpc: initialRpc,
    theme: "light", address: null, walletChain: null,
    walletBusy: false, results: emptyResults, toast: "",
  };
}

export function DashboardProvider({ children, wallet }: { children: ReactNode; wallet: AuthenticatedAccount }) {
  const { address, chainId: walletChain } = wallet.session;
  const themeKey = `zeno.dashboard.theme.${address.toLowerCase()}`;
  const [{ subscribe, readSnapshot, commit }] = useState(() => createAccountStore(address));
  const data = useSyncExternalStore(subscribe, readSnapshot, () => emptyWorkspace);
  const [network, updateNetwork] = useState<NetworkKey>(walletChain === networks.mainnet.id ? "mainnet" : "testnet");
  const [rpc, setRpc] = useState<RpcStatus>(initialRpc);
  const [theme, updateTheme] = useState<Theme>("light");
  const [results, setResults] = useState<Record<string, string>>({});
  const [toast, setToast] = useState("");
  const controllers = useRef(new Map<string, AbortController>());
  const rpcController = useRef<AbortController | null>(null);
  const rpcVersion = useRef(0);
  const notify = useCallback((message: string) => setToast(message), []);

  const refreshRpc = useCallback(() => {
    rpcController.current?.abort();
    const controller = new AbortController(); rpcController.current = controller;
    const version = ++rpcVersion.current;
    setRpc({ ...initialRpc, state: "checking" });
    checkNetwork(network, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      .then(value => { if (version === rpcVersion.current && !controller.signal.aborted) setRpc(value); })
      .catch(() => { if (version === rpcVersion.current && !controller.signal.aborted) setRpc({ ...initialRpc, state: "unavailable", checkedAt: new Date().toISOString(), error: "The public RPC could not be verified. It may be rate limited or unavailable." }); });
  }, [network]);

  useEffect(() => { const task = setTimeout(refreshRpc, 0); return () => { clearTimeout(task); rpcController.current?.abort(); }; }, [refreshRpc]);
  useEffect(() => {
    const timer = setTimeout(() => {
      try { if (localStorage.getItem(themeKey) === "dark") updateTheme("dark"); }
      catch { /* Optional preference. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, [themeKey]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 6000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { const active = controllers.current; return () => { active.forEach(controller => controller.abort()); }; }, []);

  function setNetwork(value: NetworkKey) { rpcController.current?.abort(); ++rpcVersion.current; setRpc(initialRpc); updateNetwork(value); }
  function setTheme(value: Theme) { updateTheme(value); try { localStorage.setItem(themeKey, value); } catch { notify("Theme changed for this session; browser storage is unavailable."); } }
  function disconnect() { void wallet.disconnect(); }
  async function switchWallet() { await wallet.switchNetwork(networks[network].id); }
  async function savePolicy(policy: Policy) {
    const evaluation = evaluatePolicy(policy);
    if (evaluation.error) throw new Error(evaluation.error);
    const saved = { ...policy, name: policy.name.trim(), id: policy.id || crypto.randomUUID(), createdAt: policy.createdAt || new Date().toISOString(), hash: await sha256(policyConfiguration(policy)) };
    if (!commit(current => ({ ...current, policies: [saved, ...current.policies.filter(item => item.id !== saved.id)].slice(0, 100) }))) notify("Saved for this session only; browser storage is unavailable.");
    else notify("Policy saved locally. No on-chain registration was performed.");
    return saved;
  }
  function deletePolicy(id: string) { commit(current => ({ ...current, policies: current.policies.filter(policy => policy.id !== id) })); notify("Local policy deleted. Historical receipt hashes are retained."); }
  function saveDraft(operation: Operation, policyId: string | null) {
    const policy = data.policies.find(item => item.id === policyId);
    const job: Job = { id: `sim-${crypto.randomUUID()}`, operation, backend: "FHE", status: "Draft", mode: "simulation", createdAt: new Date().toISOString(), policyId, policyHash: policy?.hash ?? null, chainId: networks[network].id, logs: ["Configuration saved. Inputs are not persisted."] };
    commit(current => ({ ...current, jobs: [job, ...current.jobs].slice(0, 250) })); notify("Draft saved without inputs.");
  }
  async function startJob(operation: Operation, inputs: string[], policyId: string | null, backend: "FHE" | "ZKP" | "MPC" = "FHE"): Promise<Job | null> {
    const policy = data.policies.find(item => item.id === policyId);
    try {
      calculateExample(operation, inputs);
      if (policyId && !policy) throw new Error("The selected policy no longer exists.");
      if (policy) {
        const evaluation = evaluatePolicy(policy);
        if (evaluation.error || evaluation.backend !== backend || policy.operation !== operation || policy.environment !== "simulation" || policy.registerOnChain) throw new Error("This policy is incompatible with the local simulation. Change its operation, environment, or registration requirement explicitly.");
        if (await sha256(policyConfiguration(policy)) !== policy.hash) throw new Error("Policy integrity check failed. Review and save the policy again.");
      }
    } catch (error) { notify(error instanceof Error ? error.message : "Invalid workflow."); return null; }
    const controller = new AbortController();
    const id = `sim-${crypto.randomUUID()}`;
    controllers.current.set(id, controller);
    const started = performance.now();
    const job: Job = { id, operation, backend, status: "Queued", mode: "simulation", createdAt: new Date().toISOString(), policyId, policyHash: policy?.hash ?? null, chainId: networks[network].id, logs: ["Local simulation queued. No encryption or remote submission."] };
    commit(current => ({ ...current, jobs: [job, ...current.jobs].slice(0, 250) }));
    const update = (patch: Partial<Job>) => commit(current => ({ ...current, jobs: current.jobs.map(item => item.id === id ? { ...item, ...patch } : item) }));
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 30)); controller.signal.throwIfAborted();
      update({ status: "Processing", logs: [...job.logs, "Evaluating example integers locally in plaintext."] });
      const result = await localSimulationAdapter.execute(operation, inputs, controller.signal);
      controller.signal.throwIfAborted();
      const completed: Job = { ...job, status: "Completed", completedAt: new Date().toISOString(), durationMs: Math.round((performance.now() - started) * 100) / 100, logs: [...job.logs, "Local arithmetic complete. No cryptographic execution occurred.", "Result kept in memory; no sensitive inputs recorded."] };
      const receipt = await withDigest<Omit<Receipt, "digest">>({ schemaVersion: 1, kind: "zeno.simulation-receipt", id: `receipt-${crypto.randomUUID()}`, jobId: id, owner: address, operation, backend, policyHash: job.policyHash, inputCommitment: null, outputCommitment: null, executedAt: completed.completedAt!, status: "Completed", attestation: null, cryptographicProof: null, chainId: job.chainId, transactionHash: null, assurance: "local-simulation-record" });
      controller.signal.throwIfAborted();
      setResults(current => ({ ...current, [id]: result.value }));
      commit(current => ({ ...current, jobs: current.jobs.map(item => item.id === id ? completed : item), receipts: [receipt, ...current.receipts].slice(0, 250) }));
      notify("Simulation complete. A local execution record is available.");
      return completed;
    } catch (error) {
      update({ status: controller.signal.aborted ? "Cancelled" : "Failed", logs: [...job.logs, controller.signal.aborted ? "Simulation cancelled." : "Simulation failed; no receipt created."] });
      notify(controller.signal.aborted ? "Simulation cancelled." : error instanceof Error ? error.message : "Simulation failed."); return null;
    } finally { controllers.current.delete(id); }
  }
  function cancelJob(id: string) { controllers.current.get(id)?.abort(); }
  function clearData() { controllers.current.forEach(controller => controller.abort()); commit(() => ({ version: 1, policies: [], jobs: [], receipts: [] })); setResults({}); notify("Local workspace records cleared."); }

  return <WorkspaceContext.Provider value={{ data, network, setNetwork, rpc, refreshRpc, theme, setTheme, address, walletChain, walletBusy: wallet.busy, disconnect, switchWallet, savePolicy, deletePolicy, startJob, cancelJob, saveDraft, results, toast, notify, clearData }}>{children}</WorkspaceContext.Provider>;
}
