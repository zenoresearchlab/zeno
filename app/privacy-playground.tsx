"use client";

import { useState } from "react";
import { backends } from "@/lib/zeno-content";
import { operations, policyConflict, simulateWorkflow, type DemoConfig, type DemoOperation, type DemoResult, type DisclosurePolicy, type TrustPolicy } from "@/lib/privacy-demo";

const initialConfig: DemoConfig = { operation: "sum", inputs: [...operations.sum.defaults], trust: "authority", disclosure: "authorized" };

export function PrivacyPlayground() {
  const [config, setConfig] = useState<DemoConfig>(initialConfig);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [revealed, setRevealed] = useState(false);
  const operation = operations[config.operation];
  const backend = backends[operation.backend];
  const conflict = policyConflict(config);

  function update(next: DemoConfig) { setConfig(next); setResult(null); setRevealed(false); }
  function run(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); setResult(simulateWorkflow(config)); setRevealed(false); }
  const completed = result?.ok === true;

  return <div className="playground-shell">
    <div className="playground-toolbar"><span className="simulation-badge">Educational simulation</span><span>LOCAL · PLAINTEXT · EXAMPLE DATA</span></div>
    <p className="simulation-notice">This demonstration uses ordinary JavaScript arithmetic. It performs no encryption, proof generation, or multi-party protocol. Inputs remain visible in your browser; use example data only.</p>
    <div className="playground-grid">
      <form className="playground-config" onSubmit={run}>
        <h3>Configure a workflow</h3>
        <label htmlFor="demo-operation">Operation</label>
        <span className="select-wrap"><select id="demo-operation" value={config.operation} onChange={(event) => { const next = event.target.value as DemoOperation; update({ ...config, operation: next, inputs: [...operations[next].defaults] }); }}>
          {(Object.keys(operations) as DemoOperation[]).map((key) => <option key={key} value={key}>{operations[key].label}</option>)}
        </select></span>
        <fieldset className="demo-inputs"><legend>Example inputs</legend>{operation.inputs.map((label, index) => <label key={label} htmlFor={`demo-input-${index}`}>{label}<input id={`demo-input-${index}`} type="number" min={-1000000} max={1000000} step="any" required value={config.inputs[index]} onChange={(event) => update({ ...config, inputs: config.inputs.map((value, inputIndex) => inputIndex === index ? event.target.value : value) })} /></label>)}</fieldset>
        <fieldset className="demo-policy"><legend>Privacy policy</legend>
          <label htmlFor="demo-trust">Trust requirement</label><span className="select-wrap"><select id="demo-trust" value={config.trust} onChange={(event) => update({ ...config, trust: event.target.value as TrustPolicy })}><option value="authority">Individual authority permitted</option><option value="distributed">Distributed participants required</option></select></span>
          <label htmlFor="demo-disclosure">Output disclosure</label><span className="select-wrap"><select id="demo-disclosure" value={config.disclosure} onChange={(event) => update({ ...config, disclosure: event.target.value as DisclosurePolicy })}><option value="authorized">Authorized recipient only</option><option value="public">Public result permitted</option></select></span>
        </fieldset>
        <div className="backend-recommendation"><span className="eyebrow">{conflict ? "NO COMPATIBLE EXAMPLE ROUTE" : "RECOMMENDED EXAMPLE BACKEND"}</span><strong>{conflict ? "Policy conflict" : backend.name}</strong><p>{conflict ?? backend.description}</p></div>
        <button className="button button-dark run-simulation" type="submit" disabled={Boolean(conflict)}>Run simulation</button>
        <button className="reset-button" type="button" onClick={() => update({ ...initialConfig, inputs: [...initialConfig.inputs] })}>Reset example</button>
      </form>
      <div className="playground-output">
        <div className="execution-status" role="status" aria-live="polite" aria-atomic="true"><span className="eyebrow">EXECUTION STATUS</span><strong>{conflict ? "Route blocked by policy" : result && !result.ok ? "Check example inputs" : completed ? "Simulation complete" : "Ready to simulate"}</strong></div>
        <ol className="simulation-steps" aria-label="Illustrative execution stages"><li data-complete={completed}>Application requirements evaluated</li><li data-complete={completed}>Compatible example route selected</li><li data-complete={completed}>Plaintext calculation performed</li><li data-complete={completed}>Example disclosure rule applied</li></ol>
        <div className="demo-result" aria-live="polite" aria-atomic="true">
          {result && !result.ok ? <p role="alert">{result.error}</p> : result?.ok ? <>
            <p className="eyebrow">{result.label}</p>
            {config.disclosure === "public" || revealed ? <><output className="result-value">{result.value}</output><p className="result-context">{config.disclosure === "public" ? "Your example policy allows this result to be public." : "Example result revealed in this browser."}</p></> : <><span className="concealed-result" aria-label="Example result concealed">••••</span><p className="result-context">The example policy restricts who may see the output.</p><button type="button" className="button button-outline" onClick={() => setRevealed(true)}>Reveal example result</button></>}
            <p className="technical-note">This visibility toggle illustrates a policy; it provides no authentication or cryptographic access control.</p>
          </> : <><span className="result-placeholder" aria-hidden="true">[ &nbsp; &nbsp; ]</span><p>Configure an operation to explore its result and disclosure policy.</p></>}
        </div>
        <details className="demo-assumptions"><summary>Understand this mechanism</summary><p>{backend.assumption}</p><p>{backend.example}</p></details>
      </div>
    </div>
    <noscript><p className="simulation-notice">Enable JavaScript to use the simulation. The documentation explains each mechanism without JavaScript.</p></noscript>
  </div>;
}
