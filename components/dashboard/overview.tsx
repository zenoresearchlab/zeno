"use client";

import Link from "next/link";
import { useState } from "react";
import { operationNames, type Job } from "@/lib/dashboard/model";
import { networks } from "@/lib/dashboard/network";
import { protocolComponents } from "@/lib/protocol-components";
import { backends, type Backend } from "@/lib/zeno-content";
import { useWorkspace } from "./provider";
import { Badge, Icon, PageHeading, dateTime, short } from "./ui";
import styles from "./overview.module.css";

const backendKeys: Backend[] = ["fhe", "zkp", "mpc"];
const componentIcons = {
  "ZENO Engine": "engine", "ZENO Contracts": "docs", "ZENO Gateway": "network", "ZENO SDK": "keys",
};

const shortcuts = [
  { name: "Run a computation", path: "compute", icon: "compute" },
  { name: "Try a proof example", path: "proofs", icon: "proofs" },
  { name: "Open playground", path: "playground", icon: "playground" },
  { name: "Workspace documentation", path: "documentation", icon: "docs" },
];

export function NetworkStatus() {
  const state = useWorkspace();
  const chain = networks[state.network];
  const rpcLabel = {
    unchecked: "Not checked", checking: "Checking", available: "Available", unavailable: "Unavailable",
  }[state.rpc.state];

  return (
    <section className={`${styles.panel} ${styles.network}`} aria-label="Network status">
      <div className={styles.panelHeader}>
        <h2>Network status</h2>
        <button type="button" className={styles.textAction} disabled={state.rpc.state === "checking"} onClick={state.refreshRpc}>
          {state.rpc.state === "checking" ? "Checking…" : "Refresh"}
        </button>
      </div>
      <div className={styles.chain}>
        <span className={styles.networkIcon}><Icon name="network" /></span>
        <div><strong>{chain.name}</strong><small>Chain ID {chain.id}</small></div>
      </div>
      <dl className={styles.networkDetails}>
        <div><dt>Public RPC</dt><dd aria-live="polite"><Badge tone={state.rpc.state === "available" ? "green" : state.rpc.state === "unavailable" ? "red" : "neutral"}>{rpcLabel}</Badge></dd></div>
        <div><dt>Latest block</dt><dd>{state.rpc.block && state.rpc.state === "available"
          ? <a href={`${chain.explorer}/block/${state.rpc.block}`} target="_blank" rel="noreferrer">#{BigInt(state.rpc.block).toLocaleString("en-US")}</a>
          : "Not verified"}</dd></div>
        <div><dt>Wallet</dt><dd>{state.address ? short(state.address) : "Not connected"}</dd></div>
        {state.address && <div><dt>Wallet network</dt><dd>{state.walletChain === null ? "Unchecked" : state.walletChain === chain.id ? "Matched" : `Different chain (${state.walletChain})`}</dd></div>}
      </dl>
      <p className={styles.networkNote}>Public RPC reads are available when the endpoint responds. ZENO cross-chain routes are proposed.</p>
    </section>
  );
}

function JobStatus({ job }: { job: Job }) {
  return <Badge tone={job.status === "Completed" ? "green" : job.status === "Failed" ? "red" : "neutral"}>{job.status}</Badge>;
}

function RecentActivity({ jobs }: { jobs: Job[] }) {
  if (jobs.length === 0) {
    return (
      <div className={styles.empty}>
        <span className={styles.emptyIcon}><Icon name="receipts" /></span>
        <h3>No executions yet</h3>
        <p>Completed simulations and saved drafts will appear here for this network.</p>
        <Link className={styles.textAction} href="/app/compute">Open compute</Link>
      </div>
    );
  }
  return (
    <ul className={styles.activityList} aria-label="Recent local executions">
      {jobs.map(job => (
        <li key={job.id}>
          <span className={styles.activityIcon}><Icon name={job.backend === "ZKP" ? "proofs" : "compute"} /></span>
          <div className={styles.jobName}><strong>{operationNames[job.operation]}</strong><span title={job.id}>{job.backend} · {short(job.id)}</span></div>
          <time dateTime={job.createdAt}>{dateTime(job.createdAt)} WITA</time>
          <JobStatus job={job} />
        </li>
      ))}
    </ul>
  );
}

export function WorkspaceArchitecture() {
  const [selected, setSelected] = useState<Backend>("fhe");
  const backend = backends[selected];

  return (
    <section className={styles.engine} aria-labelledby="protocol-architecture-title">
      <div className={styles.engineTop}>
        <h2 id="protocol-architecture-title">Confidential Interoperability Protocol</h2>
        <p>Proposed architecture</p>
      </div>
      <ul className={styles.pipeline} aria-label="Core protocol components">
        {protocolComponents.map((component, index) => (
          <li key={component.name}>
            <Link href={`/docs#${component.name.toLowerCase().replaceAll(" ", "-")}`}>
              <span className={styles.node} data-core={component.name === "ZENO Engine"}><Icon name={componentIcons[component.name]} /></span>
              <strong className={styles.stageName}>{component.name}</strong>
              <span className={styles.componentDescription}>{component.description}</span>
            </Link>
            {index < protocolComponents.length - 1 && <span className={styles.wire} aria-hidden="true" />}
          </li>
        ))}
      </ul>
      <div className={styles.readout}>
        <div aria-live="polite" aria-atomic="true"><h3>{backend.fullName}</h3><p>{backend.example}</p></div>
        <div className={styles.switcher} role="group" aria-label="Explore cryptographic foundations">
          {backendKeys.map(key => (
            <button type="button" key={key} aria-pressed={selected === key} onClick={() => setSelected(key)}>{backends[key].name}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Overview() {
  const state = useWorkspace();
  const chainId = networks[state.network].id;
  const jobs = state.data.jobs.filter(job => job.chainId === chainId);
  const metrics = [
    { label: "Computation jobs", count: jobs.filter(job => job.backend === "FHE").length, note: "FHE simulations", icon: "compute", path: "compute" },
    { label: "Proof simulations", count: jobs.filter(job => job.backend === "ZKP").length, note: "ZKP examples", icon: "proofs", path: "proofs" },
    { label: "Saved policies", count: state.data.policies.length, note: "Across networks", icon: "engine", path: "engine" },
    { label: "Execution receipts", count: state.data.receipts.filter(receipt => receipt.chainId === chainId).length, note: "On this network", icon: "receipts", path: "receipts" },
  ];

  return (
    <div className={styles.overview}>
      <PageHeading title="Workspace overview" description="Explore the proposed protocol, configure disclosure policies, and track simulations run in this browser.">
        <Link href="/app/engine" className="d-button d-button-yellow"><Icon name="plus" />Create a workflow</Link>
      </PageHeading>
      <nav className={styles.metrics} aria-label="Workspace metrics">
        {metrics.map(metric => (
          <Link key={metric.path} href={`/app/${metric.path}`}>
            <span className={styles.metricLabel}><Icon name={metric.icon} />{metric.label}</span>
            <strong>{metric.count}</strong>
            <small>{metric.note}</small>
          </Link>
        ))}
      </nav>
      <div className={styles.layout}>
        <WorkspaceArchitecture />
        <NetworkStatus />
        <section className={`${styles.panel} ${styles.activity}`}>
          <div className={styles.panelHeader}><h2>Recent activity</h2><Link className={styles.textAction} href="/app/receipts">View receipts</Link></div>
          <RecentActivity jobs={jobs.slice(0, 5)} />
        </section>
        <section className={`${styles.panel} ${styles.shortcuts}`}>
          <div className={styles.panelHeader}><h2>Quick actions</h2></div>
          <ul>{shortcuts.map(action => (
            <li key={action.path}><Link href={`/app/${action.path}`}><Icon name={action.icon} />{action.name}</Link></li>
          ))}</ul>
        </section>
      </div>
    </div>
  );
}
