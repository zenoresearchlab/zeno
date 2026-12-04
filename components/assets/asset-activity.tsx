"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getAddress, isAddressEqual } from "viem";
import { dateTime, Icon } from "@/components/dashboard/ui";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { assetClient, canCancelAssetRequest } from "@zenoresearchlab/sdk/assets";
import type { AssetOperation, AssetSnapshot, PreparedAsset } from "@zenoresearchlab/sdk/assets/types";
import type { Hex, TransactionQuote } from "@zenoresearchlab/sdk/gateway/types";
import { displayUnits, networkName, operationNames, TransactionRef } from "./asset-common";
import styles from "./assets.module.css";

type Run = (task: () => Promise<void>) => void;
type Actions = {
  state: AssetSnapshot | null;
  busy: boolean;
  run: Run;
  onPreview: (result: PreparedAsset, amount: string) => void;
  resume: (op: AssetOperation) => Promise<void>;
  onCancelQuote: (op: AssetOperation, quote: TransactionQuote) => void;
};

export function ActivityRows({
  records,
  select,
}: {
  records: AssetOperation[];
  select: (op: AssetOperation) => void;
}) {
  return (
    <ul className={styles.records}>
      {records.map((op) => (
        <li key={op.id}>
          <button type="button" onClick={() => select(op)}>
            <span className={styles.recordIcon}>
              <Icon name={op.kind === "bridge" ? "network" : op.kind === "send" ? "payments" : "assets"} />
            </span>
            <span>
              <strong>{operationNames[op.kind]}</strong>
              <small>
                {networkName(op.chain)}
                {op.kind === "bridge" ? " → " + networkName(op.destination) : ""}
              </small>
            </span>
            <span className={styles.recordMeta}>
              <span data-status={op.status}>{op.status}</span>
              <small>{dateTime(op.updatedAt)} UTC+08:00</small>
            </span>
            <span aria-hidden="true">↗</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function OperationDisclosure({ op, busy, run }: { op: AssetOperation; busy: boolean; run: Run }) {
  const { session } = useProtocolWallet();
  const owner = isAddressEqual(op.owner, session.address as Hex);
  const [amount, setAmount] = useState<string | null>(null);
  const [reader, setReader] = useState("");
  const [hours, setHours] = useState("1");
  const [note, setNote] = useState("");
  function grant(event: FormEvent) {
    event.preventDefault();
    run(async () => {
      await assetClient.grant(
        op.id,
        getAddress(reader.trim()),
        "transfer amount",
        Date.now() + Number(hours) * 3_600_000,
      );
      setNote("Access granted for this operation.");
    });
  }
  return (
    <div className={styles.disclosure}>
      <div className={styles.headingLine}>
        <p>
          Transfer amount <strong>{amount === null ? "••••••" : displayUnits(amount) + " cUSDC"}</strong>
        </p>
        <button
          type="button"
          className={styles.textButton}
          disabled={busy}
          onClick={() =>
            amount !== null
              ? setAmount(null)
              : run(async () => setAmount((await assetClient.details(op.id)).units))
          }
        >
          {amount === null ? "Reveal amount" : "Hide amount"}
        </button>
      </div>
      {owner && (op.kind === "send" || op.kind === "bridge") && (
        <details className={styles.grant}>
          <summary>Manage access to this amount</summary>
          <form className={styles.form} onSubmit={grant}>
            <label className="pc-field">
              Reader wallet
              <input value={reader} onChange={(e) => setReader(e.target.value)} required placeholder="0x…" />
            </label>
            <label className="pc-field">
              Access expires in
              <select value={hours} onChange={(e) => setHours(e.target.value)}>
                <option value="1">1 hour</option>
                <option value="24">24 hours</option>
              </select>
            </label>
            <p className={styles.note}>
              Share the request ID with the reader. Revocation stops future reads. A reader can retain
              information already revealed.
            </p>
            <div className={styles.buttons}>
              <button type="submit" className="pc-button" disabled={busy || !reader}>
                Grant access
              </button>
              <button
                type="button"
                className={styles.textButton}
                disabled={busy || !reader}
                onClick={() =>
                  run(async () => {
                    await assetClient.revoke(op.id, getAddress(reader.trim()));
                    setNote("Access revoked for this wallet.");
                  })
                }
              >
                Revoke access
              </button>
            </div>
          </form>
          {note && (
            <p role="status" className={styles.note}>
              {note}
            </p>
          )}
        </details>
      )}
    </div>
  );
}

export function OperationDetail({
  op,
  close,
  state,
  busy,
  run,
  onPreview,
  resume,
  onCancelQuote,
}: Actions & { op: AssetOperation; close: () => void }) {
  const isOwnerOnSource = !!state && state.chain === op.chain && isAddressEqual(op.owner, state.wallet);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [op.id]);
  return (
    <section className={styles.panel} aria-label="Operation details">
      <div className={styles.headingLine}>
        <h2 ref={heading} tabIndex={-1}>
          {operationNames[op.kind]} details
        </h2>
        <button type="button" onClick={close} className={styles.textButton}>
          Close
        </button>
      </div>
      <dl className="pc-facts">
        <div>
          <dt>Status</dt>
          <dd>{op.status}</dd>
        </div>
        <div>
          <dt>{op.kind === "bridge" ? "Message ID" : "Request ID"}</dt>
          <dd>
            <code>{op.id}</code>
          </dd>
        </div>
        <div>
          <dt>Sender</dt>
          <dd>
            <code>{op.owner}</code>
          </dd>
        </div>
        <div>
          <dt>Recipient</dt>
          <dd>
            <code>{op.recipient}</code>
          </dd>
        </div>
        <div>
          <dt>Source network</dt>
          <dd>{networkName(op.chain)}</dd>
        </div>
        {op.kind === "bridge" && (
          <div>
            <dt>Destination network</dt>
            <dd>{networkName(op.destination)}</dd>
          </div>
        )}
        {op.sourceTx && (
          <div>
            <dt>Wallet transaction</dt>
            <dd>
              <TransactionRef chain={op.chain} value={op.sourceTx} />
            </dd>
          </div>
        )}
        {op.settlementTx && (
          <div>
            <dt>{op.status === "cancelled" ? "Cancellation transaction" : "Source settlement"}</dt>
            <dd>
              <TransactionRef chain={op.chain} value={op.settlementTx} />
            </dd>
          </div>
        )}
        {op.destinationTx && (
          <div>
            <dt>Destination credit</dt>
            <dd>
              <TransactionRef chain={op.destination} value={op.destinationTx} />
            </dd>
          </div>
        )}
      </dl>
      {(op.chain === 4663 || op.chain === 46630) && op.status === "pending" && (
        <p className={styles.note}>
          The relay waits for network finality before committing the balance update. You can return to
          Activity to check settlement.
        </p>
      )}
      {op.error && <p className={styles.error}>{op.error}</p>}
      {op.status === "completed" && <OperationDisclosure key={op.id} op={op} busy={busy} run={run} />}
      <div className={styles.buttons}>
        {op.status === "awaiting wallet" && isOwnerOnSource && (
          <button
            className="pc-button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const latest = await assetClient.resume(op.id);
                if (latest.status === "awaiting wallet")
                  onPreview(
                    await assetClient.quote(op.id),
                    displayUnits((await assetClient.details(op.id)).units),
                  );
                else await resume(latest);
              })
            }
          >
            Reopen preview
          </button>
        )}
        {(op.status === "pending" ||
          op.status === "in transit" ||
          op.status === "failed" ||
          op.status === "awaiting wallet") && (
          <button className="pc-button" disabled={busy} onClick={() => run(() => resume(op))}>
            Check settlement
          </button>
        )}
        {canCancelAssetRequest(state, op) && (
          <button
            className={styles.textButton}
            disabled={busy}
            onClick={() => run(async () => onCancelQuote(op, await assetClient.cancel(op.id)))}
          >
            Review cancellation
          </button>
        )}
      </div>
    </section>
  );
}

export function SharedDisclosure({ busy, run }: { busy: boolean; run: Run }) {
  const [id, setId] = useState("");
  const [amount, setAmount] = useState<string | null>(null);
  return (
    <details className={styles.panel}>
      <summary className={styles.summary}>Open a shared disclosure</summary>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (!/^0x[\da-f]{64}$/i.test(id.trim())) throw new Error("Enter a 32-byte operation ID.");
            setAmount((await assetClient.details(id.trim() as Hex)).units);
          });
        }}
      >
        <label className="pc-field">
          Operation ID
          <input
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setAmount(null);
            }}
            required
            placeholder="0x…"
          />
        </label>
        <p className={styles.note}>Use the wallet named in the unexpired grant.</p>
        {amount !== null && (
          <p>
            Authorized amount <strong>{displayUnits(amount)} cUSDC</strong>
          </p>
        )}
        {amount !== null ? (
          <button type="button" className="pc-button" onClick={() => setAmount(null)}>
            Hide amount
          </button>
        ) : (
          <button type="submit" className="pc-button" disabled={busy || !id}>
            Reveal shared amount
          </button>
        )}
      </form>
    </details>
  );
}
