"use client";

import Link from "next/link";
import { Icon } from "@/components/dashboard/ui";
import { useConsole } from "./shell";
import { observedStatus } from "@/lib/protocol/capabilities";

const parts = [
  { name: "Gateway", icon: "network", role: "Confidential cross-chain communication." },
  { name: "Engine", icon: "engine", role: "Encrypted computation on numerical inputs." },
  { name: "Contracts", icon: "receipts", role: "Programmable confidentiality onchain." },
  { name: "SDK", icon: "compute", role: "Client encryption and developer integration." },
];
const counters = [
  ["messages", "Encrypted Messages"], ["executions", "Compute Executions"],
  ["contracts", "Deployed Contracts"], ["pending", "Pending Requests"],
] as const;

function Architecture() {
  const part = (name: string) => <Link className="pc-arch-node" data-component={name} href={`/dashboard/${name.toLowerCase()}`}>ZENO {name}</Link>;
  return <figure className="pc-panel pc-architecture">
    <figcaption>Protocol architecture</figcaption>
    <div className="pc-schematic">
      <div className="pc-terminal">Applications</div><i />{part("SDK")}<i />{part("Gateway")}
      <div className="pc-branch" aria-hidden="true" />
      <div className="pc-arch-pair">{part("Engine")}{part("Contracts")}</div>
      <div className="pc-branch pc-return" aria-hidden="true" /><div className="pc-terminal">Blockchain networks</div>
    </div>
  </figure>;
}

export function NetworkConnectivity() {
  const { networks, overview } = useConsole();
  return <div className="pc-table-wrap"><table className="pc-table">
    <thead><tr><th>Network</th><th>Chain ID</th><th>Latest block</th><th>Protocol route</th><th>Endpoint</th></tr></thead>
    <tbody>{networks.map(network => {
      const probe = overview?.networks.find(p => p.id === network.id);
      const endpoint = overview?.gateway.endpoints?.[network.id];
      return <tr key={network.id}><td>{network.name}</td><td><code>{network.id}</code></td>
        <td>{probe?.block && network.explorer ? <a href={`${network.explorer}/block/${probe.block}`} target="_blank" rel="noreferrer">{probe.block}</a>
          : probe ? probe.block || "Unavailable" : "Checking"}</td>
        <td>{overview ? observedStatus(Boolean(endpoint), "Local Only") : "Checking"}</td>
        <td>{endpoint ? <code title={endpoint}>{endpoint.slice(0, 8)}…{endpoint.slice(-6)}</code> : "—"}</td></tr>;
    })}</tbody>
  </table></div>;
}

export function ProtocolOverview() {
  const { overview, error, refresh } = useConsole();
  return <div className="pc-stack">
    <header className="pc-intro pc-heading-line"><div><p className="pc-kicker">Workspace</p>
      <h1>Protocol Overview</h1><p>Monitor your confidential interoperability workspace across connected blockchain networks.</p></div>
      <button className="pc-button" onClick={refresh}>Refresh status</button>
    </header>
    {error && <p role="alert" className="pc-notice">{error}</p>}
    {overview?.historyError && <p className="pc-notice" role="status">{overview.historyError}</p>}
    <dl className="pc-metrics">{counters.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{overview?.metrics?.[key] ?? "—"}</dd></div>)}</dl>
    <div className="pc-overview-pair">
      <Architecture />
      <section className="pc-panel"><h2>Protocol components</h2><div className="pc-component-list">
        {parts.map(p => <Link key={p.name} href={`/dashboard/${p.name.toLowerCase()}`}><Icon name={p.icon} /><span><strong>ZENO {p.name}</strong><small>{p.role}</small></span><Icon name="chevron" /></Link>)}
      </div></section>
    </div>
    <section className="pc-panel"><h2>Network connectivity</h2><NetworkConnectivity /></section>
    <div className="pc-overview-pair">
      <section className="pc-panel"><h2>Recent activity</h2>{overview?.activity?.length ? <ul className="pc-feed">{overview.activity.map(event =>
        <li key={event.id}><Link href={event.href}><strong>{event.title}</strong><span>{event.status} · {new Date(event.at).toLocaleString()}</span></Link></li>)}</ul>
        : <div className="pc-empty">{overview?.historyError ? "Activity history unavailable." : overview ? "No protocol activity for this wallet yet." : "Awaiting workspace records."}</div>}</section>
      <section className="pc-panel"><h2>Protocol status</h2><dl className="pc-facts">
        <div><dt>Gateway transport</dt><dd>{overview ? observedStatus(overview.gateway.available, "Local Only") : "Checking"}</dd></div>
        <div><dt>BFV evaluator</dt><dd>{overview ? observedStatus(overview.engineAvailable, "Experimental") : "Checking"}</dd></div>
        <div><dt>Contract endpoints</dt><dd>{overview ? observedStatus(overview.gateway.available, "Local Only") : "Checking"}</dd></div>
        <div><dt>Browser SDK</dt><dd>Available</dd></div>
      </dl>{overview && <small className="pc-muted">Checked {new Date(overview.checkedAt).toLocaleTimeString()}</small>}</section>
    </div>
  </div>;
}
