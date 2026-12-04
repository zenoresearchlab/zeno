"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { isAddress, isAddressEqual, zeroAddress } from "viem";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { Icon } from "@/components/dashboard/ui";
import { assetClient, assetUnits } from "@/lib/sdk/assets";
import { assetKinds, type AssetKind, type AssetSnapshot, type PreparedAsset } from "@/lib/assets/types";
import { assetChainProfile } from "@/lib/assets/domain";
import {
  displayFee,
  displayUnits,
  networkName,
  operationNames,
  privacyNotes,
  publicGasNotice,
} from "./asset-common";
import styles from "./assets.module.css";

export function OperationForm({
  state,
  busy,
  run,
  onPreview,
}: {
  state: AssetSnapshot | null;
  busy: boolean;
  run: (fn: () => Promise<void>) => void;
  onPreview: (value: PreparedAsset, amount: string) => void;
}) {
  const { session, provider } = useProtocolWallet();
  const [kind, setKind] = useState<AssetKind>("shield");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [error, setError] = useState("");
  const profile = assetChainProfile(session.chainId);
  const custodyChain = state?.canonicalChain ?? profile?.canonicalChain;
  const canonical = session.chainId === custodyChain;
  const bridgeChain = state?.bridgeChain !== undefined ? state.bridgeChain : profile?.bridgeChain;
  const needsRecipient = kind === "send" || kind === "bridge";
  const canonicalOnly = kind === "shield" || kind === "unshield";
  const exitOnly = state?.admission?.mode === "exit-only";
  const paused = exitOnly && (kind === "shield" || kind === "send" || (kind === "bridge" && canonical));
  const permitted =
    !!state?.available && !paused && (!canonicalOnly || canonical) && (kind !== "bridge" || !!bridgeChain);
  const to = recipient.trim() || (kind === "bridge" ? session.address : "");
  function review(event: FormEvent) {
    event.preventDefault();
    if (!state || !permitted || busy) return;
    let units: bigint;
    try {
      units = assetUnits(amount);
      if (units > BigInt(state.maxUnits))
        throw new Error(`Maximum per request is ${displayUnits(state.maxUnits)} cUSDC.`);
      if (kind === "shield" && state.publicUnits !== null && units > BigInt(state.publicUnits))
        throw new Error("Insufficient public mock USDC.");
      if (needsRecipient && (!isAddress(to) || to === zeroAddress))
        throw new Error("Enter a valid recipient wallet address.");
      if (kind === "send" && isAddressEqual(to as `0x${string}`, session.address as `0x${string}`))
        throw new Error("Choose another wallet for this transfer.");
    } catch (cause) {
      setError((cause as Error).message);
      return;
    }
    setError("");
    run(async () =>
      onPreview(
        await assetClient.prepare(state, { kind, amount, recipient: needsRecipient ? to : session.address }),
        amount,
      ),
    );
  }
  return (
    <section className={styles.panel} aria-labelledby="operation-heading">
      <h2 id="operation-heading">Asset operations</h2>
      <nav className={styles.tabs} aria-label="Asset operations">
        {assetKinds.map((item) => (
          <button
            type="button"
            key={item}
            disabled={busy || (item === "bridge" && !bridgeChain)}
            title={
              item === "bridge" && !bridgeChain ? "This network has no verified bridge endpoint." : undefined
            }
            aria-pressed={kind === item}
            onClick={() => {
              setKind(item);
              setError("");
              setRecipient("");
              setAmount("");
            }}
          >
            {operationNames[item]}
          </button>
        ))}
      </nav>
      <form onSubmit={review} className={styles.form}>
        {exitOnly && (
          <p className={styles.note}>New deposits and transfers are paused. You can return funds to your own wallet on the custody network and unshield.</p>
        )}
        <label className="pc-field">
          Asset
          <select defaultValue="mock" disabled={busy}>
            <option value="mock">{kind === "shield" ? "Mock USDC" : "Confidential USDC (cUSDC)"}</option>
          </select>
        </label>
        {kind === "bridge" && bridgeChain && (
          <div className={styles.route}>
            <span>{networkName(session.chainId)}</span>
            <span aria-hidden="true">→</span>
            <strong>{networkName(bridgeChain)}</strong>
          </div>
        )}
        <label className="pc-field">
          Amount
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            maxLength={24}
            disabled={!permitted || busy}
            onChange={(e) => {
              setAmount(e.target.value);
              setError("");
            }}
            required
          />
          {kind === "shield" && state?.admission && state.admission.maxShieldUnits !== state.maxUnits && (
            <small>Deposit limit per request: {displayUnits(state.admission.maxShieldUnits)} mock USDC.</small>
          )}
        </label>
        {needsRecipient && (
          <label className="pc-field">
            Recipient wallet
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={recipient}
              placeholder={kind === "bridge" ? session.address : "0x…"}
              disabled={!permitted || busy}
              required={kind === "send"}
              onChange={(e) => {
                setRecipient(e.target.value);
                setError("");
              }}
            />
            {kind === "bridge" && <small>Leave blank to bridge to your own wallet.</small>}
          </label>
        )}
        <p className={styles.privacy}>
          <Icon name="security" />
          {privacyNotes[kind]}
        </p>
        {state?.available && bridgeChain === null && (
          <p className={styles.note}>This vault settles on {networkName(session.chainId)} only.</p>
        )}
        {state?.available && canonicalOnly && !canonical && custodyChain && (
          <p className={styles.note}>
            Switch to {networkName(custodyChain)} to {kind} against the canonical vault.
          </p>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button
          className="pc-button pc-primary"
          type="submit"
          disabled={!provider || !permitted || busy || !amount}
        >
          Review {kind}
        </button>
      </form>
    </section>
  );
}

export function AssetPreview({
  result,
  amount,
  busy,
  onConfirm,
  close,
}: {
  result: PreparedAsset;
  amount: string;
  busy: boolean;
  onConfirm: () => void;
  close: () => void;
}) {
  const { operation, quote, approval } = result;
  const transaction = approval || quote;
  const gasNotice = publicGasNotice(operation.chain);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [operation.id]);
  return (
    <section className={styles.preview} aria-labelledby="preview-title">
      <div className={styles.headingLine}>
        <h2 ref={heading} tabIndex={-1} id="preview-title">
          Review {operation.kind}
        </h2>
        <button type="button" className={styles.textButton} disabled={busy} onClick={close}>
          Close
        </button>
      </div>
      <dl className="pc-facts">
        <div>
          <dt>Amount</dt>
          <dd>
            {amount} {operation.kind === "shield" ? "mock USDC" : "cUSDC"}
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{networkName(operation.chain)}</dd>
        </div>
        {operation.kind === "bridge" && (
          <div>
            <dt>Destination</dt>
            <dd>{networkName(operation.destination)}</dd>
          </div>
        )}
        <div>
          <dt>Recipient</dt>
          <dd>
            <code>{operation.recipient}</code>
          </dd>
        </div>
        <div>
          <dt>Request ID</dt>
          <dd>
            <code>{operation.id}</code>
          </dd>
        </div>
        {transaction && (
          <div>
            <dt>{approval ? "Approval fee estimate" : "Wallet fee estimate"}</dt>
            <dd>{displayFee(transaction.feeWei)}</dd>
          </div>
        )}
      </dl>
      {gasNotice && <p className={styles.note}>{gasNotice}</p>}
      <p className={styles.privacy}>
        <Icon name="security" />
        {approval
          ? "Approve the exact public allowance first. The deposit requires a separate wallet confirmation."
          : privacyNotes[operation.kind]}
      </p>
      <button type="button" className="pc-button pc-primary" disabled={busy} onClick={onConfirm}>
        {approval ? "Approve mock USDC" : quote ? "Confirm in wallet" : "Check settlement"}
      </button>
    </section>
  );
}
