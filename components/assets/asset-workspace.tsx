"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/dashboard/ui";
import { useProtocolWallet, walletError } from "@/components/wallet/wallet-access";
import { networks } from "@/lib/dashboard/network";
import { assetChainProfile } from "@zenoresearchlab/sdk/assets/domain";
import { shortHex } from "@zenoresearchlab/sdk/gateway/client";
import { mockAssetStatus } from "@/lib/protocol/capabilities";
import { assetClient, canCancelAssetRequest, isSettlementOperator } from "@zenoresearchlab/sdk/assets";
import type { AssetOperation, PreparedAsset } from "@zenoresearchlab/sdk/assets/types";
import type { Hex, TransactionQuote } from "@zenoresearchlab/sdk/gateway/types";
import { ActivityRows, OperationDetail, SharedDisclosure } from "./asset-activity";
import { displayFee, displayUnits, networkName, publicGasNotice, TransactionRef } from "./asset-common";
import { AssetPreview, OperationForm } from "./operation-form";
import { OperatorSettlements } from "./operator-settlements";
import { useAssetSnapshot } from "./use-asset-snapshot";
import styles from "./assets.module.css";

type Extra = { stage: "faucet" | "cancel"; quote: TransactionQuote; op?: AssetOperation };

function workspaceHash(id: Hex, value?: Hex) {
  const key = "zeno.asset.tx." + id;
  try {
    if (value) sessionStorage.setItem(key, value);
    const tx = sessionStorage.getItem(key);
    return tx && /^0x[\da-f]{64}$/i.test(tx) ? (tx as Hex) : undefined;
  } catch {
    return undefined;
  }
}

export function AssetsWorkspace({ activity = false }: { activity?: boolean }) {
  const { session } = useProtocolWallet();
  const [unlock, setUnlock] = useState(0);
  useEffect(() => {
    function clearPrivateView() {
      setUnlock((value) => value + 1);
    }
    window.addEventListener("zeno:wallet-cleared", clearPrivateView);
    return () => window.removeEventListener("zeno:wallet-cleared", clearPrivateView);
  }, []);
  return <AccountAssets key={session.address + ":" + session.chainId + ":" + unlock} activity={activity} />;
}

function AccountAssets({ activity }: { activity: boolean }) {
  const { session, provider } = useProtocolWallet();
  const { state, syncError, balance, refresh, hideBalance, revealBalance } =
    useAssetSnapshot(session.address, session.chainId);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [preview, setPreview] = useState<PreparedAsset | null>(null);
  const [previewAmount, setPreviewAmount] = useState("");
  const [extra, setExtra] = useState<Extra | null>(null);
  const [lastTx, setLastTx] = useState<Hex | null>(null);
  const [detail, setDetail] = useState<AssetOperation | null>(null);
  const [filter, setFilter] = useState("all");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function run(task: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError("");
    setFeedback("");
    void task()
      .catch((e) => {
        if (active.current) setError(walletError(e));
      })
      .finally(() => {
        busy.current = false;
        if (active.current) setWorking(false);
      });
  }
  function openPreview(value: PreparedAsset, amount = "") {
    setExtra(null);
    setDetail(null);
    setPreview(value);
    setPreviewAmount(amount);
    void refresh();
  }
  async function resume(op: AssetOperation, submitted?: Hex) {
    setFeedback("Checking confirmed chain events…");
    let current = await assetClient.resume(op.id, submitted);
    const previous = !submitted && current.status === "awaiting wallet" ? workspaceHash(op.id) : undefined;
    if (previous) current = await assetClient.resume(op.id, previous);
    for (
      let step = 0;
      step < 3 && (current.status === "pending" || current.status === "in transit");
      step++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      if (!active.current) return;
      current = await assetClient.resume(op.id);
    }
    if (!active.current) return;
    hideBalance();
    setDetail(current);
    setPreview(null);
    setPreviewAmount("");
    setFeedback(
      current.status === "completed" ? "Settlement confirmed." : "Current status: " + current.status + ".",
    );
    await refresh();
  }
  async function confirm() {
    if (!preview || !state || !provider) throw new Error("Reconnect the wallet on the source network.");
    if (!preview.approval && !preview.quote) {
      await resume(preview.operation);
      return;
    }
    const wasApproval = !!preview.approval;
    const current = await assetClient.quote(preview.operation.id);
    if (current.operation.id !== preview.operation.id)
      throw new Error("The operation changed. Reopen the original request in Activity.");
    const transaction = current.approval || current.quote;
    if (!transaction) {
      await resume(current.operation);
      return;
    }
    const reviewed = preview.approval || preview.quote;
    // The gas estimate can fluctuate on an L2 between opening the preview and signing.
    // Ask for another review when it rises materially. The wallet shows the live fee.
    if (
      !reviewed ||
      !!current.approval !== wasApproval ||
      transaction.transaction.data !== reviewed.transaction.data ||
      BigInt(transaction.feeWei) * BigInt(100) > BigInt(reviewed.feeWei) * BigInt(110)
    ) {
      setPreview(current);
      setFeedback("The quote changed. Review the updated transaction.");
      return;
    }
    setFeedback("Waiting for wallet confirmation…");
    const hash = await assetClient.sign(
      provider,
      state,
      transaction,
      current.approval ? "approve" : "request",
      current.operation,
      previewAmount,
    );
    setLastTx(hash);
    if (current.approval) {
      setFeedback("Waiting for the token approval receipt…");
      await assetClient.wait(provider, hash);
      setPreview(await assetClient.quote(current.operation.id));
      setFeedback("Allowance confirmed. Review and sign the deposit.");
      await refresh();
    } else {
      workspaceHash(current.operation.id, hash);
      setPreview(null);
      setPreviewAmount("");
      setDetail(current.operation);
      await resume(current.operation, hash);
    }
  }
  async function confirmExtra() {
    if (!extra || !provider || !state) throw new Error("Reconnect the wallet before signing.");
    const operation = state.operations.find((item) => item.id === extra.op?.id) ?? extra.op;
    const hash = await assetClient.sign(provider, state, extra.quote, extra.stage, operation);
    setLastTx(hash);
    setExtra(null);
    setFeedback("Waiting for the transaction receipt…");
    await assetClient.wait(provider, hash);
    if (extra.op) await resume(extra.op);
    else {
      await refresh();
      setFeedback("Mock USDC received.");
    }
  }
  const selected =
    detail &&
    (state?.operations.find((item) => item.id === detail.id && item.updatedAt >= detail.updatedAt) || detail);
  const actions = {
    state,
    busy: working,
    run,
    onPreview: openPreview,
    resume,
    onCancelQuote: (op: AssetOperation, quote: TransactionQuote) => {
      setPreview(null);
      setExtra({ stage: "cancel", quote, op });
      setDetail(null);
    },
  };
  const records = state?.operations || [];
  const filtered = records.filter((item) => filter === "all" || item.kind === filter);
  const shownRecords = activity ? filtered : records.slice(0, 5);
  const showBridgeFilter =
    filter === "bridge" || !!assetChainProfile(session.chainId)?.bridgeChain || records.some((item) => item.kind === "bridge");
  const displayNetwork = networkName(session.chainId);
  const gasNotice = publicGasNotice(session.chainId);
  const publicNetwork = Object.values(networks).find((network) => network.id === session.chainId);
  const setupGuide = publicNetwork
    ? "/docs/deployments#operations"
    : session.chainId === 31337 || session.chainId === 31338
      ? "/docs/developers/local-development#processes"
      : "/docs/deployments";

  return (
    <div className={styles.workspace}>
      <header className={styles.pageHeading}>
        <h1>{activity ? "Activity" : "Assets"}</h1>
        <div className={styles.buttons}>
          <span className={styles.networkLabel}><Icon name="network" />{displayNetwork}</span>
          {session.chainId === networks.mainnet.id && (
            <Link href={activity ? "/app/usdg#usdg-transactions" : "/app/usdg"} className={styles.textButton}>
              {activity ? "USDG transactions" : "Open USDG vault"} <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
      </header>
      {!state && !syncError && !error && (
        <p className={styles.note} role="status">
          Reading contract configuration…
        </p>
      )}
      {syncError && (
        <p className={styles.syncNotice} role="status">{syncError}{state && " Showing the last update."}</p>
      )}
      {state && !state.available && (
        <aside className={styles.availability} aria-label="Asset service status">
          <Icon name="assets" />
          <p>{state.reason || "The asset service is unavailable on this network."}</p>
          {records.some((op) => canCancelAssetRequest(state, op)) ? (
            activity ? (
              <span>Open a pending request below to review cancellation.</span>
            ) : (
              <Link href="/app/activity">Review pending requests in Activity</Link>
            )
          ) : (
            <Link href={setupGuide}>Deployment guide <span aria-hidden="true">→</span></Link>
          )}
        </aside>
      )}
      {(feedback || error) && (
        <div className={error ? styles.alert : styles.feedback} role={error ? "alert" : "status"}>
          {error || feedback}
        </div>
      )}
      {lastTx && (
        <div className={styles.lastTx}>
          Last wallet transaction <TransactionRef value={lastTx} chain={session.chainId} />
        </div>
      )}
      {preview && (
        <AssetPreview
          result={preview}
          amount={previewAmount}
          busy={working || !provider}
          onConfirm={() => run(confirm)}
          close={() => {
            setPreview(null);
            setPreviewAmount("");
          }}
        />
      )}
      {extra && (
        <section className={styles.preview}>
          <div className={styles.headingLine}>
            <h2>{extra.stage === "faucet" ? "Claim mock USDC" : "Cancel pending request"}</h2>
            <button
              type="button"
              className={styles.textButton}
              disabled={working}
              onClick={() => setExtra(null)}
            >
              Close
            </button>
          </div>
          <p>
            {extra.stage === "faucet"
              ? `Claim 1,000 mock USDC on ${displayNetwork}. Each wallet can claim once per deployment.`
              : "Your wallet can cancel this request only while it is pending on the source chain. A pending deposit is returned to its owner."}
          </p>
          {extra.op && <p className={styles.hash}>{extra.op.id}</p>}
          <p>
            Wallet fee estimate <strong>{displayFee(extra.quote.feeWei)}</strong>
          </p>
          {gasNotice && <p className={styles.note}>{gasNotice}</p>}
          <button
            className="pc-button pc-primary"
            disabled={!provider || working}
            onClick={() => run(confirmExtra)}
          >
            Confirm in wallet
          </button>
        </section>
      )}
      {selected && (
        <OperationDetail key={selected.id} op={selected} close={() => setDetail(null)} {...actions} />
      )}
      {!activity && (
        <div className={styles.columns}>
          <section className={styles.portfolio} aria-labelledby="portfolio-heading">
            <div className={styles.balanceCard}>
              <div className={styles.balanceTitle}>
                <Icon name="security" />
                <h2 id="portfolio-heading">Confidential balance</h2>
              </div>
              <div className={styles.amount}>
                {balance === null ? (
                  <strong role="img" aria-label="Balance hidden">••••</strong>
                ) : (
                  <strong>{displayUnits(balance)}</strong>
                )}
                <span>cUSDC</span>
              </div>
              <button
                type="button"
                className={styles.balanceAction}
                disabled={balance === null && (working || !state?.available || !!syncError)}
                onClick={() => balance !== null ? hideBalance() : run(revealBalance)}
              >
                {balance === null ? "Reveal balance" : "Hide balance"}
              </button>
            </div>
            <div className={styles.ledger}>
              <dl className={styles.accountFacts}>
                <div>
                  <dt>Public balance</dt>
                  <dd>{state?.publicUnits != null ? displayUnits(state.publicUnits) + " mock USDC" : "—"}</dd>
                </div>
                <div>
                  <dt>Wallet</dt>
                  <dd>
                    {publicNetwork ? (
                      <a
                        className={styles.hashLink}
                        title={session.address}
                        aria-label={`View wallet ${session.address} on the explorer`}
                        href={publicNetwork.explorer + "/address/" + session.address}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <code>{shortHex(session.address)}</code> <span aria-hidden="true">↗</span>
                      </a>
                    ) : (
                      <code title={session.address}>{shortHex(session.address)}</code>
                    )}
                  </dd>
                </div>
                {state?.available && <div><dt>Asset service</dt><dd>{mockAssetStatus(state)}</dd></div>}
                {publicNetwork?.testnet && (
                  <div>
                    <dt>Gas</dt>
                    <dd>
                      <a href="https://faucet.testnet.chain.robinhood.com/" target="_blank" rel="noreferrer">
                        Get test ETH ↗
                      </a>
                    </dd>
                  </div>
                )}
                {state?.allowance != null && (
                  <div>
                    <dt>Vault allowance</dt>
                    <dd>{displayUnits(state.allowance)} mock USDC</dd>
                  </div>
                )}
              </dl>
              {state?.custody && (
                <details>
                  <summary>Public vault reserves</summary>
                  <p className={styles.note}>{networkName(state.custody.chain)} · block {state.custody.blockNumber}. Values in mock USDC.</p>
                  <dl className="pc-facts">
                    <div><dt>Held by vault</dt><dd>{displayUnits(state.custody.escrowUnits)}</dd></div>
                    <div><dt>Backing issued balances and transfers in transit</dt><dd>{displayUnits(state.custody.backingUnits)}</dd></div>
                    <div><dt>Deposits awaiting credit</dt><dd>{displayUnits(state.custody.pendingDepositUnits)}</dd></div>
                    <div><dt>Surplus held by vault</dt><dd>{displayUnits(state.custody.surplusUnits)}</dd></div>
                  </dl>
                </details>
              )}
              {state?.canClaim && (
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={working || !provider || !state.available}
                  onClick={() =>
                    run(async () => {
                      setExtra({ stage: "faucet", quote: await assetClient.faucet() });
                      setPreview(null);
                      setDetail(null);
                    })
                  }
                >
                  {gasNotice ? "Get mock USDC" : "Get local mock USDC"} →
                </button>
              )}
            </div>
            <p className={styles.trust}>
              The asset key service can read your mock USDC balance.{" "}
              <Link href="/docs/assets#disclosure">Balance privacy</Link>
            </p>
          </section>
          <OperationForm
            state={state}
            busy={working || !!preview || !!extra}
            run={run}
            onPreview={openPreview}
          />
        </div>
      )}
      {state && isSettlementOperator(state) && (
        <OperatorSettlements
          key={state.deployment}
          state={state}
          busy={working || !!preview || !!extra}
          run={run}
          refresh={refresh}
          submitted={setLastTx}
        />
      )}
      <section className={styles.panel} aria-label="Operation history">
        <div className={styles.headingLine}>
          <h2>{activity ? "Operations" : "Recent activity"}</h2>
          {activity ? (
            <label className={styles.filter}>
              Show
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">All operations</option>
                <option value="shield">Shield</option>
                <option value="send">Send</option>
                {showBridgeFilter && <option value="bridge">Bridge</option>}
                <option value="unshield">Unshield</option>
              </select>
            </label>
          ) : (
            <Link className={styles.textButton} href="/app/activity">
              View activity →
            </Link>
          )}
        </div>
        {shownRecords.length ? (
          <ActivityRows
            records={shownRecords}
            select={(op) => {
              setDetail(op);
              setPreview(null);
              setExtra(null);
              setFeedback("");
              setError("");
            }}
          />
        ) : (
          <p className={styles.empty}>
            {state
              ? records.length ? "No operations match this filter." : "No activity to display for this wallet."
              : syncError ? "Waiting for the asset service." : "Loading activity…"}
          </p>
        )}
      </section>
      {activity && <SharedDisclosure busy={working || !state?.available} run={run} />}
    </div>
  );
}
