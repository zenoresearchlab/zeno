"use client";

import { useRef, useState } from "react";
import { operationNames, type Receipt } from "@/lib/dashboard/model";
import { networks } from "@/lib/dashboard/network";
import { downloadJson, verifyArtifact } from "@/lib/dashboard/policy";
import { ExecutionRecords } from "./execution-records";
import { useWorkspace } from "./provider";
import { PageHeading } from "./shared";
import { Badge, Icon } from "./ui";
import styles from "./execution-records.module.css";

function ReceiptDetails({ receipt }: { receipt: Receipt }) {
  const [verification, setVerification] = useState("");
  async function verify() {
    try {
      setVerification(await verifyArtifact(receipt)
        ? "Checksum matches the exported metadata. The record describes a local simulation."
        : "Checksum mismatch. The record may have been modified.");
    } catch {
      setVerification("Integrity check unavailable in this browser.");
    }
  }

  const fields = {
    "Receipt ID": receipt.id,
    "Job ID": receipt.jobId,
    Operation: operationNames[receipt.operation],
    Backend: `${receipt.backend} simulation`,
    "Execution status": receipt.status,
    Timestamp: receipt.executedAt,
    "Configured chain ID": receipt.chainId,
    "Reported account": receipt.owner ?? "Not connected",
    "Policy hash": receipt.policyHash ?? "No saved policy",
    "Input commitment": "Not generated",
    "Output commitment": "Not generated",
    "Proof / operator attestation": "None",
    "Transaction hash": "Not submitted",
    "Record digest · SHA-256": receipt.digest,
  };

  return (
    <div className={styles.details}>
      <dl className={`d-detail-list ${styles.detailList}`}>
        {Object.entries(fields).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd className="d-break d-mono">{value}</dd></div>
        ))}
      </dl>
      <p className="d-field-note">The account and chain record the wallet and network selected for this run. Ownership and on-chain registration require separate verification. Exports contain execution metadata only.</p>
      <div className="d-form-actions">
        <button type="button" className="d-button d-button-dark" onClick={verify}>Verify record integrity</button>
        <button type="button" className="d-button d-button-outline" onClick={() => downloadJson(`${receipt.id}.json`, receipt)}>Export JSON</button>
        <button type="button" className="d-button d-button-outline" disabled>No on-chain transaction</button>
      </div>
      <p role="status" className="d-verification-message">{verification}</p>
    </div>
  );
}

export function ReceiptExplorer() {
  const state = useWorkspace();
  const [query, setQuery] = useState("");
  const [backend, setBackend] = useState("all");
  const [status, setStatus] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const networkId = networks[state.network].id;
  const receipts = state.data.receipts.filter(receipt =>
    receipt.chainId === networkId &&
    (backend === "all" || receipt.backend === backend) &&
    (status === "all" || receipt.status === status) &&
    `${receipt.id} ${receipt.jobId} ${receipt.transactionHash ?? ""}`.toLowerCase().includes(query.toLowerCase())
  );
  const selected = receipts.find(receipt => receipt.id === selectedId);
  const isFiltered = Boolean(query || backend !== "all" || status !== "all");

  return (
    <>
      <PageHeading title="Execution receipts" description="Search local simulation records, verify their checksums, and export their metadata." />
      <section className="d-panel" aria-label="Receipt explorer">
        <div className="d-filter-row">
          <label className="d-search-field">
            <Icon name="search" />
            <input aria-label="Search receipt ID, job ID, or transaction hash" placeholder="Search receipts…" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <label>
            <span className="d-sr-only">Filter backend</span>
            <select value={backend} onChange={event => setBackend(event.target.value)}>
              <option value="all">All backends</option><option>FHE</option><option>ZKP</option><option>MPC</option>
            </select>
          </label>
          <label>
            <span className="d-sr-only">Filter execution status</span>
            <select value={status} onChange={event => setStatus(event.target.value)}>
              <option value="all">All statuses</option><option>Completed</option><option>Failed</option><option>Cancelled</option>
            </select>
          </label>
        </div>
        {receipts.length ? (
          <ExecutionRecords
            kind="receipts"
            records={receipts}
            inspectorId="receipt-details"
            selectedId={selectedId}
            onInspect={id => {
              setSelectedId(id);
              dialog.current?.showModal();
            }}
          />
        ) : (
          <div className="d-empty">
            <Icon name="receipts" />
            <h2>{isFiltered ? "No matching receipts" : "No receipts yet"}</h2>
            <p>{isFiltered ? "Try a different search or clear your filters." : "Completed simulations generate a receipt for this network."}</p>
            {isFiltered && <button type="button" className="d-button" onClick={() => { setQuery(""); setBackend("all"); setStatus("all"); }}>Clear filters</button>}
          </div>
        )}
      </section>
      <details className={styles.assurance}>
        <summary>What does a receipt verify?</summary>
        <div className="d-assurance-legend">
          <div><Badge tone="yellow">Recorded</Badge><span>Local simulation metadata</span></div>
          <div><Badge>Operator-attested</Badge><span>Not integrated</span></div>
          <div><Badge>Cryptographically verified</Badge><span>Not integrated</span></div>
        </div>
        <p>A checksum can detect changes to the exported record. Checking the computation itself would require independent verification.</p>
      </details>
      <dialog
        ref={dialog}
        id="receipt-details"
        className="d-dialog"
        aria-labelledby="receipt-details-title"
        onClose={() => setSelectedId("")}
      >
        <div className="d-dialog-header">
          <h2 id="receipt-details-title">Receipt details</h2>
          <button type="button" className="d-icon-button" aria-label="Close receipt details" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        </div>
        {selected && <ReceiptDetails key={selected.id} receipt={selected} />}
      </dialog>
    </>
  );
}
