"use client";

import { useEffect, useRef, useState } from "react";
import { assetClient, isSettlementOperator } from "@zenoresearchlab/sdk/assets";
import type { AssetOperation, AssetSnapshot } from "@zenoresearchlab/sdk/assets/types";
import type { Hex, TransactionQuote } from "@zenoresearchlab/sdk/gateway/types";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { displayFee, networkName, operationNames, publicGasNotice, TransactionRef } from "./asset-common";
import styles from "./assets.module.css";

type Submission = { id: Hex; hash: Hex; submittedAt: number };
type Review = { quote: TransactionQuote; operation: AssetOperation };
const newSubmission = (id: Hex, hash: Hex): Submission => ({ id, hash, submittedAt: Date.now() });
const propagationElapsed = (submission: Submission) => Date.now() - submission.submittedAt > 120000;
function readSubmissions(key: string): Submission[] {
  try {
    const values: unknown = JSON.parse(sessionStorage.getItem(key) || "[]");
    return Array.isArray(values)
      ? values.filter(
          (item) =>
            item &&
            /^0x[0-9a-f]{64}$/i.test(item.id) &&
            /^0x[0-9a-f]{64}$/i.test(item.hash) &&
            Number.isSafeInteger(item.submittedAt),
        )
      : [];
  } catch {
    return [];
  }
}

export function OperatorSettlements({
  state,
  busy,
  run,
  refresh,
  submitted,
}: {
  state: AssetSnapshot;
  busy: boolean;
  run: (task: () => Promise<void>) => void;
  refresh: () => Promise<void>;
  submitted: (hash: Hex) => void;
}) {
  const { provider } = useProtocolWallet();
  const key = ["zeno.asset.settlements", state.chain, state.deployment, state.wallet.toLowerCase()].join(".");
  const [review, setReview] = useState<Review | null>(null);
  const [sent, setSent] = useState<Submission[]>(() => readSubmissions(key));
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(sent));
    } catch {
      /* In-memory tracking remains available. */
    }
  }, [key, sent]);
  useEffect(() => {
    if (review) heading.current?.focus();
  }, [review]);
  useEffect(() => {
    if (!sent.length) return;
    let active = true,
      checking = false,
      position = 0;
    const timer = setInterval(async () => {
      if (!active || checking || document.hidden) return;
      checking = true;
      const item = sent[position++ % sent.length];
      try {
        const record = await assetClient.resume(item.id);
        if (active && (record.status === "completed" || record.status === "cancelled")) {
          setSent((current) => current.filter((pending) => pending.id !== item.id));
          setMessage(record.status === "completed" ? "Settlement finalized." : "Request cancelled.");
        }
      } catch {
        /* The next poll or Check finality can recover after reconnection. */
      } finally {
        checking = false;
      }
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [key, sent]);

  function forget(id: Hex) {
    setSent((current) => current.filter((item) => item.id !== id));
  }
  async function reconcile(record: Submission) {
    if (!provider) throw new Error("Reconnect the operator wallet.");
    const result = await assetClient.resume(record.id);
    if (result.status === "completed" || result.status === "cancelled") {
      forget(record.id);
      setMessage(
        result.status === "completed"
          ? "Settlement finalized."
          : "The originating wallet cancelled this request.",
      );
    } else {
      const receipt = (await provider.request({
        method: "eth_getTransactionReceipt",
        params: [record.hash],
      })) as { status: string } | null;
      if (receipt?.status === "0x0") {
        forget(record.id);
        setMessage("Settlement reverted. Review a fresh quote for the current balance commitments.");
      } else if (
        !receipt &&
        propagationElapsed(record) &&
        !(await provider.request({ method: "eth_getTransactionByHash", params: [record.hash] }))
      ) {
        forget(record.id);
        setMessage(
          "This node no longer sees the settlement transaction. Check your wallet before reviewing a new quote.",
        );
      } else {
        setMessage(
          receipt
            ? "Settlement mined. Waiting for network finality."
            : "Settlement submitted. Waiting for its receipt.",
        );
      }
    }
    await refresh();
  }
  async function open(op: AssetOperation) {
    const next = await assetClient.operatorQuote(op.id);
    if (next.operation.id !== op.id || next.operation.chain !== state.chain) {
      await refresh();
      throw new Error("The settlement request changed. Review the current entry in the queue.");
    }
    setMessage("");
    setReview(next);
  }
  async function confirm() {
    if (!provider || !review) throw new Error("Reconnect the operator wallet to confirm settlement.");
    const hash = await assetClient.signSettlement(provider, state, review.quote, review.operation);
    const record = newSubmission(review.operation.id, hash);
    setSent((current) => [...current.filter((item) => item.id !== record.id), record]);
    submitted(hash);
    setReview(null);
    setMessage("Settlement submitted. Keep its transaction hash while the network finalizes it.");
    await assetClient.resume(record.id);
    await refresh();
  }
  if (!isSettlementOperator(state)) return null;
  const requests = (state.operatorRequests || []).filter(
    (op) =>
      op.chain === state.chain &&
      op.status === "pending" &&
      !!op.sourceTx &&
      !sent.some((item) => item.id === op.id),
  );
  return (
    <section className={styles.panel} aria-label="Operator settlements">
      <h2>Operator settlements</h2>
      {requests.length === 0 && sent.length === 0 && !review && (
        <p className={styles.note}>No finalized wallet requests are waiting for settlement.</p>
      )}
      {requests.map((op) => (
        <div key={op.id} className={styles.operatorRow}>
          <div>
            <strong>{operationNames[op.kind]}</strong>
            <code>{op.id}</code>
            <small>
              Wallet transaction <TransactionRef value={op.sourceTx!} chain={op.chain} />
            </small>
          </div>
          <button
            className="pc-button"
            disabled={!provider || busy || !!review}
            onClick={() => run(() => open(op))}
          >
            Review settlement
          </button>
        </div>
      ))}
      {review && (
        <div className={styles.preview}>
          <h3 tabIndex={-1} ref={heading}>
            Review operator settlement
          </h3>
          <dl className="pc-facts">
            <div>
              <dt>Operation</dt>
              <dd>
                {operationNames[review.operation.kind]} · {networkName(state.chain)}
              </dd>
            </div>
            <div>
              <dt>Request ID</dt>
              <dd>
                <code>{review.operation.id}</code>
              </dd>
            </div>
            <div>
              <dt>Vault</dt>
              <dd>
                <code>{state.canonical}</code>
              </dd>
            </div>
            <div>
              <dt>Maximum gas fee</dt>
              <dd>{displayFee(review.quote.feeWei)}</dd>
            </div>
          </dl>
          <p className={styles.note}>{publicGasNotice(state.chain)}</p>
          <div className={styles.buttons}>
            <button
              className="pc-button pc-primary"
              disabled={!provider || busy}
              onClick={() => run(confirm)}
            >
              Confirm settlement in wallet
            </button>
            <button className={styles.textButton} disabled={busy} onClick={() => setReview(null)}>
              Close
            </button>
          </div>
        </div>
      )}
      {sent.map((item) => (
        <div className={styles.operatorRow} key={item.id}>
          <div>
            <strong>Submitted settlement</strong>
            <code>{item.id}</code>
            <TransactionRef value={item.hash} chain={state.chain} />
          </div>
          <button
            className="pc-button"
            disabled={busy || !provider}
            onClick={() => run(() => reconcile(item))}
          >
            Check finality
          </button>
        </div>
      ))}
      {message && (
        <p className={styles.note} role="status">
          {message}
        </p>
      )}
    </section>
  );
}
