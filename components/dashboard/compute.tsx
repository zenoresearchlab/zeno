"use client";

import { useRef, useState } from "react";
import { networks } from "@/lib/dashboard/network";
import { operationNames, type Job, type Operation } from "@/lib/dashboard/model";
import { useWorkspace } from "./provider";
import { PageHeading, SimulationNotice } from "./shared";
import { Badge, Icon } from "./ui";
import { ExecutionRecords } from "./execution-records";
import styles from "./execution-records.module.css";

const operations: Operation[] = ["add", "subtract", "multiply", "compare", "threshold"];
export function ComputeWorkspace() {
  const state = useWorkspace();
  const inspector = useRef<HTMLHeadingElement>(null);
  const [operation, setOperation] = useState<Operation>("add");
  const [a, setA] = useState("24"); const [b, setB] = useState("18");
  const [policy, setPolicy] = useState(""); const [running, setRunning] = useState(false);
  const [selected, setSelected] = useState<string | null>(null); const [revealed, setRevealed] = useState(false);
  const jobs = state.data.jobs.filter(job => job.backend === "FHE" && job.chainId === networks[state.network].id);
  const job = jobs.find(item => item.id === selected) ?? jobs[0];
  async function run(event: React.FormEvent) {
    event.preventDefault(); setRunning(true); setRevealed(false);
    try { const completed = await state.startJob(operation, [a, b], policy || null); if (completed) setSelected(completed.id); }
    finally { setRunning(false); }
  }
  function loadDraft(item: Job) { setOperation(item.operation); setPolicy(item.policyId ?? ""); setA("24"); setB("18"); state.notify("Draft configuration loaded. Inputs reset to example values."); }

  return <><PageHeading title="Compute" description="Run an example calculation and inspect its local execution record." /><SimulationNotice />
    <div className="d-work-columns"><section className="d-panel"><div className="d-panel-heading"><h2>New computation</h2><Badge tone="yellow">FHE simulation</Badge></div><form className="d-form-body" onSubmit={run}><label>Operation<select value={operation} onChange={event => setOperation(event.target.value as Operation)}>{operations.map(value => <option value={value} key={value}>{operationNames[value]}</option>)}</select></label><div className="d-form-grid"><label>{operation === "threshold" ? "Private example value" : "Input A"}<input required type="number" step="1" min="-1000000" max="1000000" value={a} onChange={event => setA(event.target.value)} /></label><label>{operation === "threshold" ? "Threshold" : "Input B"}<input required type="number" step="1" min="-1000000" max="1000000" value={b} onChange={event => setB(event.target.value)} /></label></div><label>Input protection<select defaultValue="none"><option value="none">Plaintext example · not encrypted</option><option disabled>TFHE-rs encryption · not integrated</option></select></label><label>Privacy policy<select value={policy} onChange={event => setPolicy(event.target.value)}><option value="">Example workflow · no saved policy</option>{state.data.policies.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><div className="d-form-grid"><label>Execution environment<input readOnly value="Local browser simulation" /></label><label>Estimated execution cost<input readOnly value="Unavailable · no charge incurred" /></label></div><p className="d-field-note">Example values and results remain in memory. History and receipts contain metadata only. An authorized recipient setting is illustrative, not enforced by this simulation.</p><div className="d-form-actions"><button type="submit" className="d-button d-button-dark" disabled={running}>{running ? "Simulating…" : "Run simulation"}</button><button type="button" className="d-button d-button-outline" onClick={() => state.saveDraft(operation, policy || null)}>Save draft</button></div></form></section>
      <section className="d-panel"><div className="d-panel-heading"><h2 className={styles.inspector} id="execution-inspector" ref={inspector} tabIndex={-1}>Execution inspector</h2>{job && <Badge tone={job.status === "Completed" ? "green" : "neutral"}>{job.status}</Badge>}</div>{!job ? <div className="d-empty"><Icon name="compute" /><h3>Ready for your first job.</h3><p>Execution details and local results will appear here.</p></div> : <div className="d-inspector-body"><dl className="d-detail-list"><div><dt>Job ID</dt><dd className="d-mono d-break">{job.id}</dd></div><div><dt>Operation / backend</dt><dd>{operationNames[job.operation]} / FHE simulation</dd></div><div><dt>Local processing duration</dt><dd>{job.durationMs === undefined ? "Pending" : `${job.durationMs} ms · simulation only`}</dd></div><div><dt>Encrypted output</dt><dd>Unavailable · no encryption performed</dd></div><div><dt>Transaction</dt><dd>Not submitted</dd></div></dl><div className="d-result-box"><span className="d-section-caption">LOCAL PLAINTEXT RESULT</span>{state.results[job.id] !== undefined ? <><output>{revealed ? state.results[job.id] : "••••"}</output><button type="button" className="d-button d-button-outline" onClick={() => setRevealed(!revealed)}>{revealed ? "Hide example result" : "Reveal example result"}</button><p>Visual hiding only. It does not provide cryptographic confidentiality.</p></> : <p>{job.status === "Completed" ? "The result is no longer in memory. Rerun the example to inspect it." : "No result available."}</p>}<button type="button" className="d-text-button" disabled>Decrypt ciphertext · backend unavailable</button></div><details className="d-log-panel" open><summary>Execution logs</summary>{job.logs.map((log, index) => <p key={index}><span>{String(index + 1).padStart(2, "0")}</span>{log}</p>)}</details>{["Queued", "Processing"].includes(job.status) && <button type="button" className="d-button d-button-outline" onClick={() => state.cancelJob(job.id)}>Cancel simulation</button>}{job.status === "Draft" && <button type="button" className="d-button d-button-outline" onClick={() => loadDraft(job)}>Load draft configuration</button>}</div>}</section></div>
    <section className="d-panel d-section-gap"><div className="d-panel-heading"><h2>Computation history</h2><span className="d-muted">{jobs.length} local jobs</span></div>{jobs.length === 0 ? <div className="d-empty d-empty-compact"><p>No computations recorded on this network.</p></div> : (
        <ExecutionRecords
          kind="jobs"
          records={jobs}
          selectedId={job?.id}
          inspectorId="execution-inspector"
          onInspect={id => {
            setSelected(id);
            setRevealed(false);
            inspector.current?.focus();
          }}
        />
      )}</section>
  </>;
}
