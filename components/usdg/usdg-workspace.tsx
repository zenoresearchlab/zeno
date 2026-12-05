"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatUnits, type Address } from "viem";
import { networkName, TransactionRef } from "@/components/assets/asset-common";
import { Icon } from "@/components/dashboard/ui";
import { useProtocolWallet, walletError } from "@/components/wallet/wallet-access";
import type { EthereumProvider } from "@/lib/dashboard/network";
import { readUsdgAccount, sendUsdgAction, type UsdgAction, type UsdgManifest } from "@/lib/usdg/client";
import type { UsdgDeployment } from "@/lib/usdg/deployment";
import { DepositForm, ProofForm, RefundForm } from "./vault-forms";
import { savedTransactions, useVaultTransactions, type ShieldRecord, type VaultTransaction } from "./use-vault-transactions";
import ui from "@/components/assets/assets.module.css";
import styles from "./usdg.module.css";

export function UsdgWorkspace() {
  const { session, provider, switchNetwork, reconnect, busy } = useProtocolWallet();
  const [deployment, setDeployment] = useState<UsdgDeployment | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let loading = false;
    const controller = new AbortController();
    async function check() {
      if (loading || stopped) return;
      window.clearTimeout(timer);
      if (document.hidden) return;
      loading = true;
      try {
        const response = await fetch("/api/protocol/usdg", {
          cache: "no-store", credentials: "same-origin",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        });
        if (response.status === 401) {
          if (!stopped) setDeployment({ available: false, reason: "Your wallet session expired. Sign in again to use the USDG vault." });
          return;
        }
        if (!response.ok) throw new Error("The vault configuration check is unavailable.");
        const result: UsdgDeployment = await response.json();
        if (!stopped) setDeployment(result);
      } catch {
        if (!stopped) setDeployment({ available: false, reason: "The vault configuration could not be verified. The app will check again automatically." });
      } finally {
        loading = false;
        if (!stopped) timer = window.setTimeout(() => void check(), 30000);
      }
    }
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      stopped = true; controller.abort(); window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);

  return <div className={ui.workspace}>
    <header className={ui.pageHeading}>
      <h1>USDG vault</h1>
      <span className={ui.networkLabel}><Icon name="network" />Robinhood Chain Mainnet</span>
    </header>
    {!deployment ? <p className={ui.note} role="status">Checking the USDG vault deployment…</p> :
      !deployment.available ? <section className={ui.panel}>
        <h2>Vault unavailable</h2>
        <p role="status">{deployment.reason}</p>
        <Link href="/docs/deployments#native-usdg" className={ui.textButton}>View USDG deployment details →</Link>
      </section> : session.chainId !== 4663 ? <section className={ui.panel}>
        <h2>Switch to Robinhood Chain Mainnet</h2>
        <p className={ui.note}>Your wallet is connected to {networkName(session.chainId)}. The USDG vault runs on chain 4663.</p>
        <button type="button" className="pc-button pc-primary" disabled={busy} onClick={async () => {
          try { setError(""); await switchNetwork(4663); } catch (error) { setError(walletError(error)); }
        }}>Switch network</button>
        {error && <p className={ui.error} role="alert">{error}</p>}
      </section> : !provider ? <section className={ui.panel}>
        <h2>Reconnect your wallet</h2>
        <p className={ui.note}>Connect the wallet used for this session to read your account and review transactions.</p>
        <button type="button" className="pc-button" disabled={busy} onClick={reconnect}>Reconnect wallet</button>
      </section> : <VaultAccount key={`${session.address.toLowerCase()}:${deployment.vault}:${deployment.domain}`}
        wallet={session.address} manifest={deployment} provider={provider} />}
    {deployment && (!deployment.available || !provider || session.chainId !== 4663) &&
      <SavedReceipts key={session.address} wallet={session.address} />}
  </div>;
}

function SavedReceipts({ wallet }: { wallet: Address }) {
  const [records] = useState(() => savedTransactions(wallet));
  return records.length ? <section id="usdg-transactions" className={ui.panel}>
    <h2>Saved wallet transactions</h2>
    <p className={ui.note}>Open the explorer to check the latest receipt.</p>
    <HistoryRows records={records} />
  </section> : null;
}

function VaultAccount({ wallet, manifest, provider }: {
  wallet: Address; manifest: UsdgManifest; provider: EthereumProvider;
}) {
  const [account, setAccount] = useState<Awaited<ReturnType<typeof readUsdgAccount>> | null>(null);
  const [accountError, setAccountError] = useState("");
  const [error, setError] = useState("");
  const [signing, setSigning] = useState(false);
  const actionLock = useRef(false);
  const [retryKey, setRetryKey] = useState("");
  const [acknowledged, setAcknowledged] = useState("");
  const [mode, setMode] = useState<"Deposit" | "Proofs" | "Refund">("Deposit");
  const [refundTarget, setRefundTarget] = useState({ id: "", selection: 0 });
  const operations = useRef<HTMLElement>(null);
  const { records, pending, track, storageWarning, receiptError } = useVaultTransactions(provider, wallet, manifest.vault);
  const confirmedDeposits = new Set(records.flatMap(record =>
    record.status === "success" && record.shield ? [record.shield.id] : []));
  const pendingDeposits = records.flatMap(record =>
    record.status === "pending" && record.shield && !confirmedDeposits.has(record.shield.id) ? [record.shield] : []);
  const revision = records.map(item => item.hash + item.status).join(",");
  const [observed, setObserved] = useState("");
  useEffect(() => {
    let stopped = false;
    let busy = false;
    let timer: number | undefined;
    async function observe() {
      window.clearTimeout(timer);
      if (busy || document.hidden || stopped) return;
      busy = true;
      try {
        const fresh = await readUsdgAccount(provider, manifest, wallet);
        if (!stopped) { setAccount(fresh); setAccountError(""); setObserved(revision); }
      } catch (error) {
        if (!stopped) { setAccount(null); setAccountError(walletError(error)); }
      } finally {
        busy = false;
        if (!stopped) timer = window.setTimeout(() => void observe(), 12000);
      }
    }
    void observe();
    document.addEventListener("visibilitychange", observe);
    window.addEventListener("online", observe);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", observe);
      window.removeEventListener("online", observe);
    };
  }, [provider, wallet, manifest, revision]);

  async function submit(action: UsdgAction, label: string, shield?: ShieldRecord) {
    if (actionLock.current) return false;
    const key = action.type === "allow" ? "allow" : action.type === "deposit" ? "deposit:" + action.nonce :
      action.type === "refund" ? "refund:" + action.id : "bundle" in action ? action.type + ":" + action.bundle.statement : "";
    const previous = records.find(record => record.status === "pending" && record.actionKey === key);
    if (previous && acknowledged !== previous.hash) {
      setRetryKey(previous.hash);
      setError("A previous submission of this action is awaiting a receipt. Check the transaction in your wallet before retrying.");
      return false;
    }
    actionLock.current = true;
    setSigning(true);
    setError("");
    try {
      const hash = await sendUsdgAction(provider, manifest, wallet, action);
      track(hash, key, label, shield);
      setRetryKey(""); setAcknowledged("");
      return true;
    } catch (error) { setError(walletError(error)); return false; }
    finally { actionLock.current = false; setSigning(false); }
  }
  const paused = manifest.paused || !!account?.paused;
  const busy = signing;
  const props = { manifest, provider, wallet, paused, busy, submit };
  const context = account && JSON.stringify({
    version: 1, chainId: 4663, vault: manifest.vault, domain: manifest.domain,
    holder: wallet, balanceRef: account.balanceRef, artifactManifestSha256: manifest.artifactManifestSha256,
  }, null, 2);
  return <>
    {paused && <p className={ui.availability} role="status">The vault has paused new deposits and transfers. You can still complete an existing Shield, unshield, or request a refund.</p>}
    {manifest.issuerPaused && <p className={ui.availability} role="status">The USDG issuer has paused token transfers. Deposits, refunds and withdrawals require issuer transfers to resume.</p>}
    {accountError && <p className={ui.alert} role="alert">{accountError}</p>}
    <div className={ui.columns}>
      <section className={ui.portfolio} aria-label="USDG account">
        <div className={ui.balanceCard}>
          <div className={ui.balanceTitle}><Icon name="assets" /><h2>Public wallet balance</h2></div>
          <div className={ui.amount}><strong>{account ? formatUnits(account.balance, 6) : "—"}</strong><span>USDG</span></div>
        </div>
        <div className={ui.ledger}>
          <dl className={styles.facts}>
            <div><dt>Approved vault allowance</dt><dd>{account ? formatUnits(account.allowance, 6) + " USDG" : "—"}</dd></div>
            <div><dt>Wallet</dt><dd><code>{wallet}</code></dd></div>
            <div><dt>Verified USDG vault</dt><dd><code>{manifest.vault}</code></dd></div>
          </dl>
          <details><summary>Holder proof context</summary>
            <dl className={styles.facts}>
              <div><dt>Proof domain</dt><dd><code>{manifest.domain}</code></dd></div>
              <div><dt>Current balance commitment</dt><dd><code>{account?.balanceRef ?? "Unavailable"}</code></dd></div>
            </dl>
            {context && <a className={ui.textButton} download="context.json"
              href={"data:application/json;charset=utf-8," + encodeURIComponent(context)}>Download holder context</a>}
          </details>
        </div>
        <p className={ui.trust}>Use your private balance opening with the holder CLI to read your shielded balance.</p>
      </section>
      <section className={ui.panel} ref={operations} tabIndex={-1} aria-label="Vault operations">
        <h2>Vault operations</h2>
        <div className={styles.modes} role="group" aria-label="Vault operation">
          {(["Deposit", "Proofs", "Refund"] as const).map(item =>
            <button type="button" key={item} aria-pressed={mode === item} disabled={signing}
              onClick={() => { setMode(item); setError(""); }}>{item}</button>)}
        </div>
        {mode === "Deposit" && <DepositForm {...props} account={observed === revision ? account : null} submitted={pendingDeposits} />}
        {mode === "Proofs" && <ProofForm {...props} revision={revision} />}
        {mode === "Refund" && <RefundForm {...props} key={refundTarget.selection} initialId={refundTarget.id} />}
        {signing && <p className={ui.note} role="status">Checking the transaction and waiting for your wallet…</p>}
        {pending && <p className={ui.note} role="status">Submitted wallet transactions are checked automatically for finality.</p>}
        {error && <p className={ui.alert} role="alert">{error}</p>}
        {error && retryKey && records.some(record => record.hash === retryKey && record.status === "pending") &&
          <label><input type="checkbox" checked={acknowledged === retryKey} onChange={event => setAcknowledged(event.target.checked ? retryKey : "")} /> I verified that the previous transaction was dropped or replaced and want to retry this action.</label>}
      </section>
    </div>
    <section id="usdg-transactions" className={ui.panel}>
      <div className={styles.heading}><h2>Wallet transactions</h2><span className={styles.meta}>Saved on this device</span></div>
      {storageWarning && <p className={ui.alert} role="alert">{storageWarning}</p>}
      {receiptError && pending && <p className={ui.note} role="status">Receipt lookup is unavailable. Checking again automatically.</p>}
      {records.length ? <HistoryRows records={records} onRefund={id => {
        setRefundTarget(previous => ({ id, selection: previous.selection + 1 }));
        setMode("Refund");
        setError("");
        operations.current?.focus();
      }} /> : <p className={ui.empty}>Your submitted USDG transactions will appear here.</p>}
    </section>
  </>;
}

function HistoryRows({ records, onRefund }: { records: VaultTransaction[]; onRefund?: (id: string) => void }) {
  return <ul className={styles.history}>
        {records.map(record => <li key={record.hash}>
          <div className={styles.heading}><strong>{record.label}</strong>
            <span>{record.status === "success" ? "Confirmed" : record.status === "reverted" ? "Reverted" : "Submitted"}</span></div>
          <span><TransactionRef chain={4663} value={record.hash} /></span>
          {record.shield && <details><summary>Shield request details</summary>
            <dl className={styles.facts}>
              <div><dt>Request ID</dt><dd><code>{record.shield.id}</code></dd></div>
              <div><dt>Nonce for the holder CLI</dt><dd><code>{record.shield.nonce}</code></dd></div>
              <div><dt>Public amount in base units</dt><dd><code>{record.shield.units}</code></dd></div>
            </dl>
            {record.status === "success" && onRefund && <button type="button" className={ui.textButton}
              onClick={() => onRefund(record.shield!.id)}>Check refund eligibility</button>}
          </details>}
        </li>)}
      </ul>;
}
