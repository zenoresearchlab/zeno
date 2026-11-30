"use client";

import { useState } from "react";
import { type ProofArtifact } from "@/lib/dashboard/model";
import { downloadJson, verifyArtifact, withDigest } from "@/lib/dashboard/policy";
import { useWorkspace } from "./provider";
import { PageHeading, SimulationNotice } from "./shared";
import { Badge, Icon } from "./ui";

export function ProofWorkspace() {
  const state = useWorkspace();
  const [template, setTemplate] = useState("threshold");
  const [value, setValue] = useState("25"); const [threshold, setThreshold] = useState("18");
  const [artifact, setArtifact] = useState<ProofArtifact | null>(null);
  const [running, setRunning] = useState(false); const [verification, setVerification] = useState("");
  const supported = template === "threshold";
  async function generate(event: React.FormEvent) {
    event.preventDefault(); if (!supported) return;
    setRunning(true); setArtifact(null); setVerification("");
    try {
      const job = await state.startJob("threshold", [value, threshold], null, "ZKP");
      if (!job) return;
      setArtifact(await withDigest<Omit<ProofArtifact, "digest">>({ schemaVersion: 1, kind: "zeno.simulated-proof", id: `example-${crypto.randomUUID()}`, template: "threshold", publicSignals: { threshold: Number(threshold), conditionMet: Number(value) >= Number(threshold) }, circuitId: null, proof: null, transactionHash: null, createdAt: new Date().toISOString() }));
    } catch { state.notify("The simulated artifact could not be generated."); }
    finally { setRunning(false); }
  }
  async function importArtifact(file: File | undefined) {
    if (!file) return;
    if (file.size > 100_000) { setVerification("Artifact too large. Use a JSON file smaller than 100 KB."); return; }
    try {
      const input: unknown = JSON.parse(await file.text());
      const valid = typeof input === "object" && input !== null && "kind" in input && input.kind === "zeno.simulated-proof" && await verifyArtifact(input);
      setVerification(valid ? "Simulation artifact checksum matches. This does not verify a zero-knowledge proof or authenticate its creator." : "Invalid simulation artifact or checksum mismatch. No cryptographic proof verified.");
    } catch { setVerification("Unable to read this JSON artifact. No proof verified."); }
  }
  return <><PageHeading title="Proofs" description="Simulate a threshold check and inspect the public signals it produces." /><SimulationNotice>Only threshold evaluation is simulated. No circuits, proving keys, verifier contracts, or real proofs are integrated. A user-entered balance is never treated as authenticated asset ownership.</SimulationNotice><div className="d-work-columns"><section className="d-panel"><div className="d-panel-heading"><h2>Proof configuration</h2><Badge>Experimental</Badge></div><form className="d-form-body" onSubmit={generate}><label>Proof template<select value={template} onChange={event => { setTemplate(event.target.value); setArtifact(null); }}><option value="threshold">Proof of threshold · simulation</option><option value="knowledge">Proof of knowledge · planned</option><option value="eligibility">Proof of eligibility · planned</option><option value="commitment">Proof of commitment · planned</option><option value="financial">Financial eligibility · unavailable</option></select></label>{supported ? <><label>Private input · example value<input required type="number" step="1" min="-1000000" max="1000000" value={value} onChange={event => { setValue(event.target.value); setArtifact(null); }} /></label><label>Public input · minimum threshold<input required type="number" step="1" min="-1000000" max="1000000" value={threshold} onChange={event => { setThreshold(event.target.value); setArtifact(null); }} /></label><div className="d-inline-code">Condition: private value ≥ public threshold</div></> : <div className="d-unavailable-box"><Icon name="proofs" /><h3>{template === "financial" ? "Authenticated asset state required." : "Circuit not implemented."}</h3><p>{template === "financial" ? "This template requires verifiable asset-state integration and a compatible circuit. Arbitrary entered balances cannot establish ownership." : "No compatible circuit, parameters, or proof system is connected for this template."}</p></div>}<dl className="d-detail-list"><div><dt>Circuit identifier</dt><dd>Not implemented</dd></div><div><dt>Proof system</dt><dd>Not integrated</dd></div><div><dt>On-chain verification</dt><dd>Unavailable</dd></div></dl><label className="d-checkbox"><input type="checkbox" disabled />Verify on-chain · contract unavailable</label><button type="submit" className="d-button d-button-dark" disabled={!supported || running}>{running ? "Simulating…" : "Generate simulated artifact"}</button></form></section><section className="d-panel"><div className="d-panel-heading"><h2>Artifact inspector</h2><Badge tone={artifact ? "yellow" : "neutral"}>{artifact ? "Simulation complete" : "Not generated"}</Badge></div><div className="d-inspector-body">{artifact ? <><div className="d-result-box"><span className="d-section-caption">ILLUSTRATIVE STATEMENT</span><output>{artifact.publicSignals.conditionMet ? "Condition met" : "Condition not met"}</output><p>Computed from local example inputs. No proof was generated.</p></div><h3>Public signals</h3><pre className="d-json">{JSON.stringify(artifact.publicSignals, null, 2)}</pre><dl className="d-detail-list"><div><dt>Proof data</dt><dd>None · simulated artifact</dd></div><div><dt>Verification result</dt><dd>No cryptographic verification</dd></div><div><dt>Verification transaction</dt><dd>Not submitted</dd></div></dl><button type="button" className="d-button d-button-outline" onClick={() => downloadJson("zeno-simulated-proof.json", artifact)}>Export simulation artifact</button></> : <div className="d-empty d-empty-compact"><Icon name="proofs" /><h3>Make the statement explicit.</h3><p>A public threshold and the example outcome appear here after simulation. The private witness is never included in exports.</p></div>}<div className="d-import-box"><h3>Check an exported artifact</h3><p>This checks a simulation file&apos;s SHA-256 checksum. It is not a proof verifier.</p><label className="d-file-label">Import simulation JSON<input type="file" accept="application/json,.json" onChange={event => void importArtifact(event.target.files?.[0])} /></label><p role="status" className="d-verification-message">{verification}</p></div></div></section></div></>;
}
