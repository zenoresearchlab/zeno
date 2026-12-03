"use client";

import Link from "next/link";
import { networks } from "@/lib/dashboard/network";
import { downloadJson } from "@/lib/dashboard/policy";
import { PrivacyPlayground } from "@/app/privacy-playground";
import { DeveloperExample } from "@/app/developer-example";
import { NetworkStatus } from "./overview";
import { protocolComponents } from "@/lib/protocol-components";
import { useWorkspace } from "./provider";
import { PageHeading, SimulationNotice } from "./shared";
import { Badge, Icon } from "./ui";

export function SettingsWorkspace({ section }: { section: "network" | "security" | "preferences" }) {
  const state = useWorkspace(); const chain = networks[state.network];
  return <><PageHeading title={section === "network" ? "Network settings" : section === "security" ? "Workspace security" : "Preferences"} description={section === "network" ? "Check the active Robinhood network and its public RPC." : section === "security" ? "Review what this browser stores and the limits of local simulations." : "Change appearance and manage local workspace records."} />{section === "network" ? <div className="d-work-columns"><NetworkStatus /><section className="d-panel"><div className="d-panel-heading"><h2>Network configuration</h2><Badge>{chain.testnet ? "Testnet" : "Mainnet"}</Badge></div><div className="d-inspector-body"><dl className="d-detail-list"><div><dt>Selected network</dt><dd>{chain.name}</dd></div><div><dt>Chain ID</dt><dd>{chain.id}</dd></div><div><dt>Native currency</dt><dd>ETH</dd></div><div><dt>Configuration source</dt><dd><a href="https://docs.robinhood.com/chain/connecting/" target="_blank" rel="noreferrer">Official connection guide</a></dd></div><div><dt>Public RPC</dt><dd className="d-break d-mono">{chain.rpc}</dd></div><div><dt>Explorer</dt><dd><a href={chain.explorer} target="_blank" rel="noreferrer">Open block explorer</a></dd></div><div><dt>Last check</dt><dd>{state.rpc.checkedAt ?? "Not checked"}</dd></div></dl><div className="d-form-actions"><button type="button" className="d-button d-button-dark" disabled={state.rpc.state === "checking"} onClick={state.refreshRpc}>{state.rpc.state === "checking" ? "Checking RPC…" : "Check RPC connection"}</button><button type="button" className="d-button d-button-outline" disabled={!state.address || state.walletBusy} onClick={() => state.setNetwork(state.network === "testnet" ? "mainnet" : "testnet")}>Switch to {state.network === "testnet" ? "Mainnet" : "Testnet"}</button></div>{state.rpc.error && <p className="d-field-note" role="status">{state.rpc.error}</p>}<p className="d-field-note">Use the workspace network selector to switch your connected wallet. Sign the new challenge to continue on that network.</p><a className="d-text-button" href="https://docs.robinhood.com/chain/connecting/" target="_blank" rel="noreferrer">Official network configuration</a></div></section></div> : section === "security" ? <><section className="d-panel"><div className="d-panel-heading"><h2>Security boundary</h2><Badge>Development</Badge></div><div className="d-security-grid">{[{ title: "Private keys stay with your wallet", text: "Privy connects your wallet to the dashboard. Your wallet signs the login challenge and prompts you separately for transactions." }, { title: "Inputs are ephemeral", text: "Simulation values and results stay in browser memory. They are not included in persisted history or public-style receipts." }, { title: "Policies are configurations", text: "Saved policies are not cryptographically enforced. A recipient address does not authenticate its owner." }, { title: "Receipts have limited assurance", text: "SHA-256 checksums detect modifications relative to a digest. They are not signatures, attestations, or proof of correct computation." }, { title: "Local storage is not encrypted", text: "Policies, job metadata, and simulation receipts are saved in this browser. Other scripts on this origin or users of this browser may access them." }, { title: "Production services are not integrated", text: "FHE, ZKP, MPC, confidential asset contracts, operator attestations, and on-chain registration require separate implementation and review." }].map(item => <article key={item.title}><Icon name="security" /><h3>{item.title}</h3><p>{item.text}</p></article>)}</div></section></> : <><section className="d-panel"><div className="d-panel-heading"><h2>Appearance</h2></div><div className="d-settings-row"><div><h3>Workspace theme</h3><p>Choose a light or dark appearance for this workspace.</p></div><div className="d-segmented" role="group" aria-label="Dashboard appearance">{(["light", "dark"] as const).map(theme => <button type="button" key={theme} aria-pressed={state.theme === theme} onClick={() => state.setTheme(theme)}>{theme === "light" ? "Light" : "Dark"}</button>)}</div></div><div className="d-settings-row"><div><h3>Timestamp display</h3><p>Workspace history uses WITA (UTC+08:00). Exports use ISO UTC timestamps.</p></div><Badge>Asia/Makassar</Badge></div></section><section className="d-panel d-section-gap"><div className="d-panel-heading"><h2>Local workspace data</h2></div><div className="d-settings-row"><div><h3>Export your records</h3><p>Policies, job metadata, and receipts. Simulation inputs and outputs are excluded.</p></div><button type="button" className="d-button d-button-outline" onClick={() => downloadJson("zeno-local-workspace.json", state.data)}>Export JSON</button></div><div className="d-settings-row"><div><h3>Clear local records</h3><p>Removes this browser&apos;s policies, history, and simulation receipts.</p></div><button type="button" className="d-button d-button-outline d-danger-text" onClick={() => { if (window.confirm("Clear all local ZENO workspace records? Export a copy first if you need them.")) state.clearData(); }}>Clear local workspace</button></div></section></>}</>;
}
export function ApiKeysWorkspace() { return <><PageHeading title="API keys" description="Review the status of developer credentials and API access." /><section className="d-panel"><div className="d-panel-heading"><h2>API keys</h2><Badge>Unavailable</Badge></div><div className="d-empty"><Icon name="keys" /><h3>No API service is configured.</h3><p>Key creation, access scopes, rotation, and usage monitoring require an authenticated backend. No browser-generated strings are presented as usable credentials.</p><button type="button" className="d-button d-button-dark" disabled>Create API key · unavailable</button><Link className="d-text-button" href="/app/documentation">Read the integration plan</Link></div></section></>; }
export function DashboardPlayground() { return <><PageHeading title="Playground" description="Try a sample computation and see how trust and disclosure settings affect the result." /><div className="d-embedded-playground"><PrivacyPlayground /></div><p className="d-disclaimer">These ephemeral playground examples do not create jobs or receipts. Use Compute or Proofs for recorded simulation workflows.</p></>; }
export function DashboardDocumentation() {
  return <>
    <PageHeading title="Workspace documentation" description="Use the dashboard tools and explore the architecture of the proposed Confidential Interoperability Protocol.">
      <Link className="d-button d-button-yellow" href="/docs/features"><Icon name="docs" />Dashboard feature guide</Link>
    </PageHeading>
    <div className="d-work-columns">
      <section className="d-panel">
        <div className="d-panel-heading"><h2>Available in this workspace</h2><Badge tone="yellow">Local tools</Badge></div>
        <div className="d-doc-list">
          <article><h3>Policy configuration</h3><p>Create and export a disclosure policy. Saving a configuration generates a SHA-256 hash of its public fields.</p></article>
          <article><h3>Computation and proof simulations</h3><p>Run arithmetic and threshold checks on plaintext example integers. The exported artifact records the simulated outcome.</p></article>
          <article><h3>Execution receipts</h3><p>Completed simulations produce local metadata and a checksum. Inputs and results stay in memory.</p></article>
          <article><h3>Wallet and network reads</h3><p>Use your signed-in wallet to check its network and public balance. The workspace verifies the RPC chain ID before reading blocks or balances.</p></article>
        </div>
      </section>
      <section className="d-panel">
        <div className="d-panel-heading"><h2>Protocol components</h2><Badge>Proposed</Badge></div>
        <div className="d-doc-list">
          {protocolComponents.map(component => (
            <article key={component.name}>
              <h3><Link className="d-text-button" href={`/docs#${component.name.toLowerCase().replaceAll(" ", "-")}`}>{component.name}</Link></h3>
              <p>{component.description}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
    <section className="d-panel d-section-gap">
      <div className="d-panel-heading"><h2>Proposed SDK experience</h2><Link className="d-text-button" href="/docs#cross-chain-messaging">Trace a cross-chain request</Link></div>
      <div className="d-inspector-body"><DeveloperExample /></div>
    </section>
    <SimulationNotice>Production execution would require message authentication, verification of encrypted results, and an enforceable key-release policy. <Link className="d-text-button" href="/docs#trust-assumptions">Read the trust assumptions</Link>.</SimulationNotice>
  </>;
}
