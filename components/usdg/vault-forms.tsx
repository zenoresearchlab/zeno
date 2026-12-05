"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatUnits, isAddressEqual, type Address, type Hex } from "viem";
import type { EthereumProvider } from "@/lib/dashboard/network";
import { newUsdgNonce, parseUsdgAmount, parseUsdgBundle, readPendingShield, readUsdgApproval,
  shieldRequestId, type UsdgAction, type UsdgBundle, type UsdgManifest } from "@/lib/usdg/client";
import { recoverShieldReceipt } from "@/lib/usdg/deposit-receipt";
import { walletError } from "@/components/wallet/wallet-access";
import type { ShieldRecord } from "./use-vault-transactions";
import ui from "@/components/assets/assets.module.css";
import styles from "./usdg.module.css";

type Props = {
  provider: EthereumProvider;
  manifest: UsdgManifest;
  wallet: Address;
  busy: boolean;
  paused: boolean;
  submit: (action: UsdgAction, label: string, shield?: ShieldRecord) => Promise<boolean>;
};
type Account = { balance: bigint; allowance: bigint; balanceRef: Hex; paused: boolean };

export function DepositForm({ manifest, wallet, busy, paused, submit, account, submitted }: Props & { account: Account | null; submitted: ShieldRecord[] }) {
  const [input, setInput] = useState("");
  const [review, setReview] = useState<{ amount: bigint; nonce: Hex; id: Hex } | null>(null);
  const [error, setError] = useState("");
  const blocked = busy || paused || manifest.issuerPaused || !account;

  function prepare(event: FormEvent) {
    event.preventDefault();
    if (blocked || !account) return;
    try {
      const amount = parseUsdgAmount(input.trim());
      if (amount > account.balance) throw new Error("The deposit exceeds your public USDG balance.");
      const nonce = submitted.find(deposit => deposit.units === amount.toString())?.nonce ?? newUsdgNonce();
      setReview({ amount, nonce, id: shieldRequestId(manifest.domain, wallet, nonce, amount) });
      setError("");
    } catch (error) { setError(walletError(error)); }
  }
  const approval = !!review && !!account && account.allowance < review.amount;
  async function confirm() {
    if (!review || !account || blocked) return;
    const { nonce, amount, id } = review;
    const units = amount.toString();
    const label = `${approval ? "Approve" : "Deposit"} ${formatUnits(amount, 6)} USDG`;
    const sent = await submit({ type: approval ? "allow" : "deposit", amount, nonce }, label,
      approval ? undefined : { id, nonce, units });
    if (sent && !approval) { setReview(null); setInput(""); }
  }
  return <form className={styles.form} onSubmit={prepare}>
    <label className="pc-field">Deposit amount (USDG)
      <input type="text" inputMode="decimal" autoComplete="off" placeholder="0.00" required
        maxLength={80} value={input} disabled={blocked || !!review}
        onChange={event => { setInput(event.target.value); setError(""); }} />
    </label>
    <p className={ui.note}>The deposit amount and wallet address are public. Complete the deposit with a Shield proof or request a refund.</p>
    {error && <p className={ui.error} role="alert">{error}</p>}
    {review ? <div className={styles.review}>
      <strong>{approval ? "Review token approval" : "Review vault deposit"}</strong>
      <p>{approval ? "Allow the vault to spend " : "Deposit "}{formatUnits(review.amount, 6)} USDG{approval ? "." : " into the vault."}</p>
      <dl className={styles.facts}>
        <div><dt>Vault</dt><dd><code>{manifest.vault}</code></dd></div>
        <div><dt>Holder CLI nonce</dt><dd><code>{review.nonce}</code></dd></div>
        <div><dt>Public amount in base units</dt><dd>{review.amount.toString()}</dd></div>
      </dl>
      <div className={styles.actions}>
        <button className="pc-button pc-primary" type="button" disabled={blocked || review.amount > (account?.balance ?? BigInt(0))}
          onClick={() => void confirm()}>{approval ? "Approve exact amount" : "Confirm deposit"}</button>
        <button className="pc-button" type="button" disabled={busy} onClick={() => setReview(null)}>Edit amount</button>
      </div>
    </div> : <button className="pc-button pc-primary" disabled={blocked || !input}>Review deposit</button>}
  </form>;
}

export function RefundForm({ provider, manifest, wallet, busy, submit, initialId }: Props & { initialId: string }) {
  const [source, setSource] = useState<"request" | "transaction">("request");
  const [id, setId] = useState(initialId);
  const [review, setReview] = useState<{ id: Hex; amount: bigint; nonce?: Hex; pending: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  async function lookup(event: FormEvent) {
    event.preventDefault();
    if (checking) return;
    setError(""); setReview(null); setChecking(true);
    try {
      const clean = id.trim();
      if (source === "transaction") {
        setReview(await recoverShieldReceipt(provider, manifest, wallet, clean));
        return;
      }
      if (!/^0x[\da-f]{64}$/i.test(clean)) throw new Error("Enter a 32-byte Shield request ID.");
      const request = await readPendingShield(provider, manifest, clean as Hex);
      if (request.amount === BigInt(0) || !isAddressEqual(request.owner, wallet))
        throw new Error("This wallet has no refundable deposit for that request.");
      setReview({ id: clean as Hex, amount: request.amount, pending: true });
    } catch (error) { setError(walletError(error)); }
    finally { setChecking(false); }
  }
  return <form className={styles.form} onSubmit={lookup}>
    <label className="pc-field">Find your deposit by
      <select value={source} disabled={checking || busy} onChange={event => {
        setSource(event.target.value as typeof source); setId(""); setReview(null); setError("");
      }}>
        <option value="request">Shield request ID</option>
        <option value="transaction">Deposit transaction hash</option>
      </select>
    </label>
    <label className="pc-field">{source === "request" ? "Shield request ID" : "Deposit transaction hash"}
      <input value={id} onChange={event => { setId(event.target.value); setReview(null); setError(""); }}
        spellCheck={false} autoComplete="off" placeholder="0x…" maxLength={66} disabled={checking || busy} required />
    </label>
    <p className={ui.note}>{source === "request" ? "Use the Shield request ID to check if your USDG can be refunded." :
      "Use your original deposit transaction from wallet activity to recover the nonce, amount and request ID on this device."}</p>
    {error && <p className={ui.error} role="alert">{error}</p>}
    {review ? <div className={styles.review}>
      <strong>{review.pending ? "Refund" : "Original deposit"} {formatUnits(review.amount, 6)} USDG</strong>
      {review.nonce && <dl className={styles.facts}>
        <div><dt>Request ID</dt><dd><code>{review.id}</code></dd></div>
        <div><dt>Holder CLI nonce</dt><dd><code>{review.nonce}</code></dd></div>
        <div><dt>Public amount in base units</dt><dd>{review.amount.toString()}</dd></div>
      </dl>}
      {review.pending ? <p className={ui.note}>Funds will return to <code>{wallet}</code> if you confirm a refund.</p> :
        <p className={ui.note}>This deposit has already been settled or refunded.</p>}
      {review.pending && <button className="pc-button pc-primary" type="button" disabled={busy || manifest.issuerPaused}
        onClick={async () => {
          if (await submit({ type: "refund", id: review.id }, `Refund ${formatUnits(review.amount, 6)} USDG`)) {
            setReview(null); setId("");
          }
        }}>Confirm refund</button>}
    </div> : <button className="pc-button" disabled={busy || checking || !id.trim()}>{checking ? "Checking deposit…" : source === "request" ? "Find refundable deposit" : "Recover deposit details"}</button>}
  </form>;
}

const transitionNames = ["Shield", "Transfer", "Unshield"] as const;
export function ProofForm({ manifest, wallet, provider, busy, paused, submit, revision }: Props & { revision: string }) {
  const [bundle, setBundle] = useState<UsdgBundle | null>(null);
  const [error, setError] = useState("");
  const [approved, setApproved] = useState<boolean | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const fileVersion = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const { vault, domain } = manifest;
  const transfer = bundle?.transition.kind === 1;
  const owner = !!bundle && isAddressEqual(wallet, bundle.transition.owner);
  const recipient = transfer && !!bundle && isAddressEqual(wallet, bundle.transition.recipient);
  const approvalFile = recipient && !!bundle?.statement && !bundle.proof;
  useEffect(() => {
    if (!bundle || !transfer) return;
    let cancelled = false;
    let timer: number | undefined;
    async function observe(file: UsdgBundle) {
      try {
        const value = await readUsdgApproval(provider, manifest, file);
        if (!cancelled) setApproved(value);
      } catch { if (!cancelled) setApproved(null); }
      if (!cancelled) timer = window.setTimeout(() => void observe(file), 8000);
    }
    void observe(bundle);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [provider, manifest, bundle, transfer, revision]);

  async function load(file?: File) {
    const version = ++fileVersion.current;
    setBundle(null); setError(""); setAcknowledged(false); setApproved(null);
    if (!file) return;
    try {
      if (file.size > 128 * 1024) throw new Error("Choose a public holder file smaller than 128 KB.");
      let raw;
      try { raw = JSON.parse(await file.text()); } catch { throw new Error("The selected file is not valid JSON."); }
      if (version !== fileVersion.current) return;
      const parsed = parseUsdgBundle(raw, manifest);
      if (!isAddressEqual(wallet, parsed.transition.owner) &&
          !(parsed.transition.kind === 1 && isAddressEqual(wallet, parsed.transition.recipient))) {
        throw new Error("Choose a file for this wallet.");
      }
      setBundle(parsed);
    } catch (error) { if (version === fileVersion.current) setError(walletError(error)); }
  }
  const issuerBlocked = manifest.issuerPaused && bundle?.transition.kind === 2;
  const executable = bundle?.proof && owner;
  const canExecute = executable && !issuerBlocked && (!transfer || (!paused && approved === true));
  const kind = bundle ? transitionNames[bundle.transition.kind] : "";
  async function sign(type: "execute" | "accept" | "revoke") {
    if (!bundle) return;
    const label = type === "execute" ? `Execute ${kind}` :
      type === "accept" ? "Approve incoming transfer" : "Revoke transfer approval";
    if (await submit({ type, bundle }, label) && type === "execute") {
      setBundle(null);
      if (input.current) input.current.value = "";
    }
  }
  return <div className={styles.form}>
    <p className={ui.note}>Generate the proof with the <Link className={styles.normalLink} href="/docs/deployments#native-usdg">holder CLI</Link>. Select its public <code>execute.json</code> or your own <code>approval.json</code>. Keep private openings and backups on your device.</p>
    <label className="pc-field">Public proof or recipient approval file
      <input className={styles.file} type="file" accept=".json,application/json" ref={input}
        disabled={busy} onChange={event => void load(event.target.files?.[0])} />
    </label>
    {error && <p className={ui.error} role="alert">{error}</p>}
    {bundle && <div className={styles.review}>
      <strong>{kind} review</strong>
      <dl className={styles.facts}>
        <div><dt>Owner</dt><dd><code>{bundle.transition.owner}</code></dd></div>
        {transfer && <div><dt>Recipient</dt><dd><code>{bundle.transition.recipient}</code></dd></div>}
        {!transfer && <div><dt>Public amount</dt><dd>{formatUnits(bundle.transition.publicAmount, 6)} USDG</dd></div>}
        {transfer && <div><dt>Incoming approval</dt><dd>{approved === null ? "Checking on-chain status…" : approved ? "Approved for this statement" : "Awaiting recipient approval"}</dd></div>}
        {bundle.statement && <div><dt>Statement</dt><dd><code>{bundle.statement}</code></dd></div>}
      </dl>
      {approvalFile && approved === false && <label>
        <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /> I generated this approval with my holder CLI, checked the agreed amount, and saved my new private opening.
      </label>}
      {approvalFile && <div className={styles.actions}>
        {approved === true ? <button className="pc-button" disabled={busy} onClick={() => void sign("revoke")}>Revoke approval</button> :
          <button className="pc-button pc-primary" disabled={busy || approved !== false || paused || !acknowledged}
            onClick={() => void sign("accept")}>Approve incoming transfer</button>}
      </div>}
      {executable && <>
        <label><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /> I prepared this proof with my holder CLI and backed up its private recovery file.</label>
        <button className="pc-button pc-primary" disabled={busy || !canExecute || !acknowledged}
          onClick={() => void sign("execute")}>Confirm {kind}</button>
      </>}
      {!approvalFile && !executable && <p className={ui.note}>{recipient ? "Choose the approval file generated with your holder CLI." : "Choose the final proof bundle to execute this transition."}</p>}
      <details><summary>Vault and proof domain</summary><code>{vault}</code><br /><code>{domain}</code></details>
    </div>}
  </div>;
}
