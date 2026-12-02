"use client";

import { useRef, useState, type FormEvent } from "react";
import { newPolicy, evaluatePolicy, schemas, downloadJson, policyConfiguration } from "@/lib/dashboard/policy";
import { operationNames, type Policy, type Operation } from "@/lib/dashboard/model";
import { useWorkspace } from "./provider";
import { Badge, Icon, PageHeading, short } from "./ui";

export function PolicyBuilder() {
  const state = useWorkspace();
  const [policy, setPolicy] = useState<Policy>(() => ({ ...newPolicy(), name: "My confidential workflow" }));
  const [saving, setSaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const evaluation = evaluatePolicy(policy);

  function openPolicy(next: Policy) {
    setPolicy(next);
    nameInput.current?.focus({ preventScroll: true });
    document.getElementById("policy-builder")?.scrollIntoView({ block: "start" });
  }

  const set = <K extends keyof Policy>(key: K, value: Policy[K]) => setPolicy(current => ({ ...current, [key]: value, hash: "" }));
  const allowed: Record<Policy["kind"], Operation[]> = { compute: ["add", "subtract", "multiply", "compare", "threshold"], verify: ["threshold"], collaborate: ["average"], inference: ["inference"] };
  async function save(event: FormEvent) { event.preventDefault(); setSaving(true); try { setPolicy(await state.savePolicy(policy)); } catch (error) { state.notify(error instanceof Error ? error.message : "Policy could not be saved."); } finally { setSaving(false); } }

  return <>
    <PageHeading title="Policy builder" description="Define a local workflow, choose its disclosure rules, and preview the proposed cryptographic operation.">
      <button type="button" className="d-button d-button-outline" onClick={() => openPolicy({ ...newPolicy(), name: "New workflow" })}>
        <Icon name="plus" />New policy
      </button>
      <a className="d-button d-policy-jump" href="#policy-preview">View preview</a>
    </PageHeading>
    <div className="d-split-layout">
      <form className="d-panel d-form-panel" id="policy-builder" tabIndex={-1} onSubmit={save}>
        <div className="d-panel-heading"><h2>Policy builder</h2><Badge>Local configuration</Badge></div>
      <fieldset className="d-policy-group"><legend>Workload</legend><div className="d-form-grid">
      <label className="d-full">Operation name<input ref={nameInput} required maxLength={80} value={policy.name} onChange={event => set("name", event.target.value)} /></label>
      <label>Operation type<select value={policy.kind} onChange={event => { const kind = event.target.value as Policy["kind"]; const operation = allowed[kind][0]; setPolicy(current => ({ ...current, kind, operation, inputSchema: schemas[operation], hash: "" })); }}><option value="compute">Confidential computation</option><option value="verify">Private verification</option><option value="collaborate">Collaborative computation</option><option value="inference">Confidential inference</option></select></label>
      <label>Supported operation<select value={policy.operation} onChange={event => { const operation = event.target.value as Operation; setPolicy(current => ({ ...current, operation, inputSchema: schemas[operation], hash: "" })); }}>{allowed[policy.kind].map(operation => <option value={operation} key={operation}>{operationNames[operation]}</option>)}</select></label>
      <label className="d-full">Input schema<textarea rows={3} className="d-mono" value={policy.inputSchema} onChange={event => set("inputSchema", event.target.value)} /><small>Schema fields describe inputs. Do not put actual values or secrets here.</small></label>
      </div></fieldset>
      <fieldset className="d-policy-group"><legend>Access and disclosure</legend><div className="d-form-grid">
      <label>Confidentiality requirement<select value={policy.confidentiality} onChange={event => set("confidentiality", event.target.value as Policy["confidentiality"])}><option value="strict">Strict input confidentiality</option><option value="distributed">Distributed trust required</option></select></label>
      <label>Disclosure policy<select value={policy.disclosure} onChange={event => set("disclosure", event.target.value as Policy["disclosure"])}><option value="authorized">Authorized recipient only</option><option value="public-result">Public result permitted</option></select></label>
      <label className="d-full">Authorized recipient<input placeholder="0x…" value={policy.recipient} maxLength={42} onChange={event => set("recipient", event.target.value)} /><small>Enter the address that should receive the result.</small>{state.address && <button type="button" className="d-text-button" onClick={() => set("recipient", state.address!)}>Use connected wallet</button>}</label>
      </div></fieldset>
      <fieldset className="d-policy-group"><legend>Execution settings</legend><div className="d-form-grid">
      <label>Execution environment<select value={policy.environment} onChange={event => set("environment", event.target.value as Policy["environment"])}><option value="simulation">Local educational simulation</option><option value="remote">Cryptographic backend — planned</option></select></label>
      <label>Maximum budget · ETH<input type="number" required min="0" max="1000000" step="any" value={policy.budget} onChange={event => set("budget", event.target.value)} /><small>No cost estimate or paid execution is available.</small></label>
      <label className="d-checkbox-row d-full"><input type="checkbox" checked={policy.registerOnChain} onChange={event => set("registerOnChain", event.target.checked)} /><span>Require on-chain policy registration<small>Configuration only. Registry contract integration is planned.</small></span></label>
    </div></fieldset>{evaluation.error && <p className="d-validation" role="status">{evaluation.error}</p>}<div className="d-form-actions"><button type="submit" className="d-button d-button-dark" disabled={saving || Boolean(evaluation.error)}>{saving ? "Saving…" : policy.id ? "Save changes" : "Create policy"}</button><button type="button" className="d-button d-button-outline" disabled={Boolean(evaluation.error)} onClick={() => { try { downloadJson("zeno-policy-configuration.json", { schemaVersion: 1, configuration: policyConfiguration(policy), policyHash: policy.hash || null }); } catch { state.notify("Correct the input schema before exporting."); } }}>Export JSON</button></div></form>
      <aside className="d-policy-preview d-panel" id="policy-preview" aria-labelledby="policy-preview-heading" tabIndex={-1}><div className="d-panel-heading"><h2 id="policy-preview-heading">Policy preview</h2><Badge tone={evaluation.compatible ? "yellow" : "neutral"}>{evaluation.error ? "Review settings" : evaluation.backend ? "Concept match" : "Unavailable"}</Badge></div><div className="d-preview-backend"><span className="d-preview-mark" aria-hidden="true"><Icon name="engine" /></span><span className="d-eyebrow">Proposed backend</span><strong>{evaluation.backend ?? "No supported backend"}</strong><p>{evaluation.reason}</p></div><dl className="d-detail-list"><div><dt>Supported operation</dt><dd>{operationNames[policy.operation]}</dd></div><div><dt>Expected output</dt><dd>{policy.operation === "threshold" || policy.operation === "compare" ? "Statement outcome" : policy.operation === "inference" ? "Not specified" : "Numeric result"}</dd></div><div><dt>Execution</dt><dd>{policy.environment === "simulation" ? "Plaintext simulation only" : "Backend unavailable"}</dd></div><div><dt>Registration</dt><dd>{policy.registerOnChain ? "Required · unavailable" : "Not requested"}</dd></div><div><dt>Policy hash · SHA-256</dt><dd className="d-break d-mono">{policy.hash || "Generated when saved"}</dd></div></dl><div className="d-assumptions"><h3>Security assumptions</h3><p>{evaluation.assumptions}</p><p>The simulation does not enforce confidentiality or recipient authorization. A compatible recommendation is not a security guarantee.</p></div><details className="d-json-preview"><summary>Configuration preview</summary><pre>{(() => { try { return JSON.stringify(policyConfiguration(policy), null, 2); } catch { return "Input schema contains invalid JSON."; } })()}</pre></details><button type="button" className="d-button d-button-outline" disabled title="Policy registry contracts are not integrated">Register commitment · unavailable</button>
        <a className="d-button d-policy-jump" href="#policy-builder">Back to builder</a>
      </aside>
    </div>
    <section className="d-panel d-section-gap"><div className="d-panel-heading"><h2>Saved policies</h2><span className="d-muted">{state.data.policies.length} local configurations</span></div>{state.data.policies.length === 0 ? <div className="d-empty d-empty-compact"><Icon name="engine" /><h3>No policies yet.</h3><p>Define the requirements above to create your first configuration.</p></div> : <div className="d-policy-list">{state.data.policies.map(item => <article id={`policy-${item.id}`} key={item.id}><div><strong>{item.name}</strong><small>{evaluatePolicy(item).backend ?? "Planned"} · {operationNames[item.operation]} · <span className="d-mono">{short(item.hash)}</span></small></div><div className="d-inline-actions"><button type="button" onClick={() => openPolicy(item)}>Edit</button><button type="button" onClick={() => openPolicy({ ...item, id: "", name: `${item.name.slice(0, 70)} copy`, hash: "", createdAt: "" })}>Duplicate</button><button type="button" onClick={() => downloadJson(`${item.id}.json`, { schemaVersion: 1, configuration: policyConfiguration(item), policyHash: item.hash })}>Export</button><button type="button" className="d-danger-text" onClick={() => { if (window.confirm(`Delete local policy “${item.name}”?`)) state.deletePolicy(item.id); }}>Delete</button></div></article>)}</div>}</section>
  </>;
}
