"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatEther, isAddress, isAddressEqual } from "viem";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { prepareEncryptedInputs } from "@zenoresearchlab/sdk/engine/client";
import { engineOperations } from "@zenoresearchlab/sdk/engine/types";
import { protocolJson, shortHex } from "@zenoresearchlab/sdk/gateway/client";
import type { GatewaySnapshot, Message, Mode, Operation, TransactionQuote } from "@zenoresearchlab/sdk/gateway/types";

type Result = { message: Message } & Partial<TransactionQuote>;
export function GatewayPanel() {
  const { session, provider } = useProtocolWallet();
  const [tab, setTab] = useState("Messaging"),
    [snapshot, setSnapshot] = useState<GatewaySnapshot | null>(null),
    [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false),
    [source, setSource] = useState(session.chainId),
    [destination, setDestination] = useState(0);
  const [target, setTarget] = useState(""),
    [recipient, setRecipient] = useState(session.address),
    [mode, setMode] = useState<Mode>("compute");
  const [operation, setOperation] = useState<Operation>("add"),
    [left, setLeft] = useState("17"),
    [right, setRight] = useState("25");
  const [detail, setDetail] = useState(""),
    [quote, setQuote] = useState<Result | null>(null);
  const networks = snapshot?.networks || [];
  const name = (id: number) => networks.find((n) => n.id === id)?.name || "Unselected";
  const receiver = target.trim() || snapshot?.route?.destination || "";
  const active = snapshot?.messages.find((m) => m.id === detail);
  useEffect(() => {
    let mounted = true;
    protocolJson<GatewaySnapshot>("gateway")
      .then((data) => {
        if (!mounted) return;
        setSnapshot(data);
        setDestination(
          data.route?.destinationChain || data.networks.find((n) => n.id !== session.chainId)?.id || 0,
        );
        const selected = new URLSearchParams(window.location.search).get("message");
        if (selected) {
          setDetail(selected);
          setTab("Activity");
        }
      })
      .catch((error) => {
        if (mounted) setFeedback(error instanceof Error ? error.message : "Gateway availability could not be loaded.");
      });
    return () => {
      mounted = false;
    };
  }, [session.address, session.chainId]);
  async function refresh() {
    setSnapshot(await protocolJson<GatewaySnapshot>("gateway"));
  }
  const validNumber = (value: string) => /^\d{1,3}$/.test(value) && Number(value) <= 255;
  const problem = !snapshot?.available
    ? snapshot?.reason || "Checking route availability…"
    : source === destination
      ? "Source and destination must be different."
      : source !== 31337 || destination !== 31338
        ? "This route has no verified messaging endpoints."
        : session.chainId !== source
          ? "Select Local source in the wallet network selector before signing."
          : !isAddress(receiver)
            ? "Enter a valid receiving contract."
            : !isAddress(recipient) || !isAddressEqual(recipient, session.address)
              ? "Use your connected wallet. This tab holds its encryption key."
              : !validNumber(left) || !validNumber(right)
                ? "Enter two whole numbers between 0 and 255."
                : "";
  async function prepare() {
    if (problem || busy) return;
    setBusy(true);
    setFeedback("Encrypting inputs in this browser…");
    setQuote(null);
    try {
      const payload = await prepareEncryptedInputs(
        session.address,
        Number(left),
        Number(right),
        mode === "compute" ? operation : "add",
      );
      const result = await protocolJson<Result>("gateway", {
        action: "prepare",
        source,
        destination,
        receiver,
        recipient,
        payloadId: payload.payloadId,
        mode,
      });
      setQuote(result);
      setDetail(result.message.id);
      setFeedback("Inputs encrypted. Review the gas estimate before signing.");
      await refresh();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not prepare the request.");
    } finally {
      setBusy(false);
    }
  }
  async function reconcile(id: string, sign: boolean) {
    if (busy) return;
    setBusy(true);
    setFeedback("Checking confirmed chain events…");
    try {
      let result = await protocolJson<Result>("gateway", { action: "resume", id });
      if (result.transaction && sign) {
        if (!provider) throw new Error("Reconnect your wallet to sign this transaction.");
        if (session.chainId !== 31337) throw new Error("Authenticate on Local source before signing.");
        setFeedback("Awaiting wallet signature…");
        const submittedTx = await provider.request({
          method: "eth_sendTransaction",
          params: [result.transaction],
        });
        setFeedback("Checking the source confirmation and destination receipt…");
        result = await protocolJson<Result>("gateway", { action: "resume", id, submittedTx });
      }
      setDetail(id);
      setQuote(null);
      setFeedback(result.message.error || result.message.status);
      setTab("Activity");
      await refresh();
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Wallet request failed. You can resume from Activity.",
      );
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  function edit(fn: () => void) {
    setQuote(null);
    setFeedback("");
    fn();
  }
  return (
    <div className="pc-stack">
      <header className="pc-intro">
        <p className="pc-kicker">ZENO GATEWAY</p>
        <h1>Confidential Messaging</h1>
        <p>Connect blockchain networks through encrypted communication and coordinated execution.</p>
      </header>
      <nav className="pc-tabs" aria-label="Gateway workspace">
        {["Messaging", "Activity", "Requests"].map((item) => (
          <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </nav>
      {!snapshot && !feedback && <p className="pc-muted" role="status">Loading Gateway records…</p>}
      {snapshot && tab === "Messaging" && (
        <div className="pc-grid">
          <section className="pc-panel pc-stack">
            <h2>Compose a request</h2>
            <div className="pc-grid">
              <label className="pc-field">
                Source network
                <select
                  value={source}
                  disabled={busy}
                  onChange={(e) => edit(() => setSource(Number(e.target.value)))}
                >
                  {networks.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pc-field">
                Destination network
                <select
                  value={destination}
                  disabled={busy}
                  onChange={(e) => edit(() => setDestination(Number(e.target.value)))}
                >
                  {networks.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="pc-field">
              Destination contract
              <input
                value={receiver}
                disabled={busy}
                spellCheck={false}
                placeholder="Verified receiver address"
                onChange={(e) => edit(() => setTarget(e.target.value))}
              />
            </label>
            <label className="pc-field">
              Execution mode
              <select
                value={mode}
                disabled={busy}
                onChange={(e) => edit(() => setMode(e.target.value as Mode))}
              >
                <option value="message">Encrypted Message</option>
                <option value="compute">Encrypted Computation</option>
              </select>
            </label>
            {mode === "compute" && (
              <label className="pc-field">
                Operation
                <select
                  value={operation}
                  disabled={busy}
                  onChange={(e) => edit(() => setOperation(e.target.value as Operation))}
                >
                  {Object.entries(engineOperations).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="pc-grid">
              <label className="pc-field">
                Input A
                <input
                  inputMode="numeric"
                  value={left}
                  disabled={busy}
                  onChange={(e) => edit(() => setLeft(e.target.value))}
                />
              </label>
              <label className="pc-field">
                Input B
                <input
                  inputMode="numeric"
                  value={right}
                  disabled={busy}
                  onChange={(e) => edit(() => setRight(e.target.value))}
                />
              </label>
            </div>
            <p className="pc-muted">
              Two unsigned 8-bit values. BFV encryption runs in this tab; the chain carries a commitment to
              the sealed inputs.
            </p>
            <label className="pc-field">
              Authorized recipient
              <input
                value={recipient}
                disabled={busy}
                spellCheck={false}
                onChange={(e) => edit(() => setRecipient(e.target.value as typeof recipient))}
              />
            </label>
          </section>
          <aside className="pc-panel pc-stack">
            <h2>Transaction summary</h2>
            <dl className="pc-details">
              <div>
                <dt>Route</dt>
                <dd>
                  {name(source)} → {name(destination)}
                </dd>
              </div>
              <div>
                <dt>Destination contract</dt>
                <dd>{receiver || "Unconfigured"}</dd>
              </div>
              <div>
                <dt>Encryption</dt>
                <dd>Microsoft SEAL · BFV</dd>
              </div>
              <div>
                <dt>Operation</dt>
                <dd>{mode === "compute" ? engineOperations[operation] : "Message delivery"}</dd>
              </div>
              <div>
                <dt>Estimated source fee</dt>
                <dd>
                  {quote?.feeWei
                    ? formatEther(BigInt(quote.feeWei)) + " ETH"
                    : "Available after route validation"}
                </dd>
              </div>
              <div>
                <dt>Protocol fee</dt>
                <dd>{snapshot?.available ? "0 ETH on the local test route" : "Unavailable"}</dd>
              </div>
            </dl>
            <p className="pc-muted">
              {problem ||
                "Destination gas is paid by the local relay operator. A single confirmed source block is sufficient on these disposable chains."}
            </p>
            {quote ? (
              <button
                type="button"
                className="pc-button pc-primary"
                disabled={busy || !!problem || !provider}
                onClick={() => void reconcile(quote.message.id, true)}
              >
                Sign source transaction
              </button>
            ) : (
              <button
                type="button"
                className="pc-button pc-primary"
                disabled={busy || !!problem}
                onClick={() => void prepare()}
              >
                Encrypt &amp; Send
              </button>
            )}
          </aside>
        </div>
      )}
      {snapshot && tab === "Activity" && (
        <section className="pc-panel pc-stack">
          <h2>Message explorer</h2>
          {!snapshot?.messages.length ? (
            <p className="pc-empty">
              Your cross-chain requests will appear here after you prepare a message.
            </p>
          ) : (
            <div className="pc-scroll">
              <table className="pc-table">
                <thead>
                  <tr>
                    <th>Message</th>
                    <th>Route</th>
                    <th>Status</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.messages.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <button className="pc-button" onClick={() => setDetail(m.id)}>
                          {shortHex(m.id)}
                        </button>
                      </td>
                      <td>
                        {name(m.source)} → {name(m.destination)}
                      </td>
                      <td>{m.status}</td>
                      <td>{new Date(m.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {active && (
            <div className="pc-stack">
              <h3>Message details</h3>
              <dl className="pc-details">
                {Object.entries({
                  "Message ID": active.id,
                  Sender: active.owner,
                  "Source network": name(active.source),
                  "Destination network": name(active.destination),
                  "Destination contract": active.receiver,
                  Recipient: active.recipient,
                  "Encrypted payload reference": active.commitment,
                  "Source transaction": active.sourceTx || active.submittedTx,
                  "Destination transaction": active.destinationTx,
                  "Result registration": active.resultTx,
                  "Encrypted output digest": active.resultDigest,
                  Updated: new Date(active.updatedAt).toLocaleString(),
                }).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value || "Awaiting confirmation"}</dd>
                  </div>
                ))}
              </dl>
              {active.timeline && (
                <>
                  <h3>Confirmed lifecycle</h3>
                  <dl className="pc-details">
                    {active.timeline.map((entry) => (
                      <div key={entry.status}>
                        <dt>{entry.status}</dt>
                        <dd>
                          <time dateTime={entry.at}>{new Date(entry.at).toLocaleTimeString()}</time>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
              {active.error && <p>{active.error}</p>}
              {!["Delivered", "Result available", "Failed"].includes(active.status) && (
                <div>
                  <button
                    className="pc-button"
                    disabled={busy}
                    onClick={() => void reconcile(active.id, false)}
                  >
                    Check / resume delivery
                  </button>{" "}
                  {active.status === "Awaiting signature" && (
                    <button
                      className="pc-button pc-primary"
                      disabled={busy || session.chainId !== 31337 || !provider}
                      onClick={() => void reconcile(active.id, true)}
                    >
                      Sign source transaction
                    </button>
                  )}
                </div>
              )}
              {active.executionId && (
                <Link className="pc-button" href={"/dashboard/engine?execution=" + active.executionId}>
                  Inspect encrypted result
                </Link>
              )}
            </div>
          )}
        </section>
      )}
      {snapshot && tab === "Requests" && (
        <section className="pc-panel pc-stack">
          <h2>Computation requests &amp; recipient permissions</h2>
          {!snapshot?.messages.some((m) => m.mode === "compute") ? (
            <p className="pc-empty">No cross-chain computation requests for this wallet.</p>
          ) : (
            snapshot.messages
              .filter((m) => m.mode === "compute")
              .map((m) => (
                <div key={m.id} className="pc-stack">
                  <strong>
                    {engineOperations[m.operation]} · {m.status}
                  </strong>
                  <code>{m.recipient}</code>
                  <span>Authorized recipient · {shortHex(m.commitment)}</span>
                  {m.executionId ? (
                    <Link href={"/dashboard/engine?execution=" + m.executionId}>
                      Open authorized disclosure
                    </Link>
                  ) : (
                    <button
                      className="pc-button"
                      onClick={() => {
                        setDetail(m.id);
                        setTab("Activity");
                      }}
                    >
                      Inspect pending request
                    </button>
                  )}
                </div>
              ))
          )}
          <h3>Authorized decryption requests</h3>
          {!snapshot?.disclosures.length ? (
            <p className="pc-empty">No authorized result retrievals recorded.</p>
          ) : (
            snapshot.disclosures.map((d) => (
              <p key={d.id}>
                {shortHex(d.messageId)} · {d.status} · {shortHex(d.recipient)} ·{" "}
                {new Date(d.at).toLocaleString()}
              </p>
            ))
          )}
          <p className="pc-muted">
            Decryption takes place in the recipient’s browser with the original encryption key.
          </p>
        </section>
      )}
      {feedback && (
        <p role="status" className="pc-status">
          {feedback}
        </p>
      )}
    </div>
  );
}
