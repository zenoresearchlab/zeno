"use client";

import { useEffect, useState } from "react";
import { formatEther, isAddress } from "viem";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { protocolJson, shortHex } from "@zenoresearchlab/sdk/gateway/client";
import { templates } from "@/lib/contracts/templates";
import type { Deployment, LocalRoute, TransactionQuote } from "@zenoresearchlab/sdk/gateway/types";

type Registry = { deployments: Deployment[]; route: LocalRoute | null; available: boolean; reason: string };
export function ContractsPanel() {
  const { session, provider } = useProtocolWallet();
  const [tab, setTab] = useState("My Contracts"),
    [snapshot, setSnapshot] = useState<Registry | null>(null);
  const [registryError, setRegistryError] = useState("");
  const [kind, setKind] = useState<string>("CrossChainReceiver"),
    [address, setAddress] = useState(""),
    [parameter, setParameter] = useState(""),
    [interaction, setInteraction] = useState<"applyAddition" | "rotate">("applyAddition");
  const [notice, setNotice] = useState(""),
    [output, setOutput] = useState(""),
    [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<TransactionQuote | null>(null),
    [hash, setHash] = useState("");
  const template = templates.find((t) => t.kind === kind)!,
    deployment = snapshot?.deployments.find((d) => d.address === address);
  const templateReady = kind === "EncryptedCounter" || kind === "CrossChainReceiver";
  const canWrite = !!snapshot?.available && session.chainId === 31338;
  useEffect(() => {
    let current = true;
    protocolJson<Registry>("contracts")
      .then((data) => {
        if (current) { setSnapshot(data); setRegistryError(""); }
      })
      .catch((error) => {
        if (current) setRegistryError(error instanceof Error ? error.message : "Could not load the contract registry.");
      });
    return () => {
      current = false;
    };
  }, [session.address]);
  function reset() {
    setOutput("");
    setNotice("");
    setHash("");
    setQuote(null);
  }
  async function perform(
    action:
      | "deploy"
      | "confirm"
      | "inspect"
      | "rotate"
      | "sign"
      | "confirmInteraction"
      | "applyAddition"
      | "confirmAddition",
  ) {
    setBusy(true);
    setNotice("");
    try {
      if (action === "sign") {
        if (!quote) throw new Error("Review a transaction first.");
        if (!provider) throw new Error("Reconnect your wallet to sign this transaction.");
        const tx = await provider.request({ method: "eth_sendTransaction", params: [quote.transaction] });
        if (typeof tx !== "string") throw new Error("No wallet transaction hash returned.");
        setHash(tx);
        setQuote(null);
        setNotice("Transaction submitted. Verify its receipt to update the registry.");
      } else if (action === "deploy" || action === "rotate" || action === "applyAddition") {
        setQuote(await protocolJson<TransactionQuote>("contracts", { action, kind, address, parameter }));
      } else if (action === "confirm" || action === "confirmInteraction" || action === "confirmAddition") {
        await protocolJson("contracts", { action, kind, address, parameter, hash });
        setSnapshot(await protocolJson<Registry>("contracts"));
        setNotice("Transaction confirmed on Local destination.");
        setQuote(null);
        setHash("");
        if (action === "confirm") setTab("My Contracts");
      } else {
        const value = await protocolJson("contracts", { action, address, parameter });
        setOutput(JSON.stringify(value, null, 2));
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Contract request failed.");
    } finally {
      setBusy(false);
    }
  }
  const txReview = quote && (
    <div className="pc-stack">
      <h3>Transaction preview</h3>
      <p>
        {tab === "Templates"
          ? "Deploy " + template.name
          : interaction === "rotate"
            ? "Set evaluator"
            : "Apply encrypted addition"}{" "}
        on Local destination · {formatEther(BigInt(quote.feeWei))} ETH estimated gas
      </p>
      <code>{quote.transaction.to || "Contract creation"}</code>
      <button
        className="pc-button pc-primary"
        disabled={busy || !canWrite || !provider}
        onClick={() => void perform("sign")}
      >
        Sign transaction
      </button>
    </div>
  );
  return (
    <div className="pc-stack">
      <header className="pc-intro">
        <p className="pc-kicker">ZENO CONTRACTS</p>
        <h1>Build confidential smart contracts.</h1>
        <p>
          Integrate programmable confidentiality into blockchain applications using reusable contract
          infrastructure.
        </p>
      </header>
      <nav className="pc-tabs" aria-label="Contracts workspace">
        {["My Contracts", "Templates", "Interaction"].map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              reset();
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      {!snapshot && <p className="pc-notice" role="status">{registryError || "Loading the contract registry…"}</p>}
      {snapshot && tab === "My Contracts" && (
        <section className="pc-panel pc-stack">
          <h2>Verified deployments</h2>
          {!snapshot?.deployments.length ? (
            <p className="pc-empty">
              No verified deployments for this wallet. Explore the local testnet templates to deploy a
              contract.
            </p>
          ) : (
            <div className="pc-scroll">
              <table className="pc-table">
                <thead>
                  <tr>
                    <th>Contract</th>
                    <th>Address</th>
                    <th>Network</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.deployments.map((d) => (
                    <tr key={d.tx}>
                      <td>
                        <button
                          className="pc-button"
                          onClick={() => {
                            setAddress(d.address);
                            setParameter("");
                            reset();
                            setTab("Interaction");
                          }}
                        >
                          {d.kind}
                        </button>
                      </td>
                      <td>
                        <code>{shortHex(d.address)}</code>
                      </td>
                      <td>Local destination</td>
                      <td>{new Date(d.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {tab === "Templates" && (
        <section className="pc-panel pc-stack">
          <h2>Contract templates</h2>
          <label className="pc-field">
            Template
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                reset();
              }}
            >
              {templates.map((t) => (
                <option value={t.kind} key={t.kind}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="pc-kicker">{template.state}</span>
            <h3>{template.name}</h3>
            <p>{template.description}</p>
          </div>
          <dl className="pc-details">
            <div>
              <dt>Required network</dt>
              <dd>{templateReady ? "Local destination · 31338" : "Under design"}</dd>
            </div>
            <div>
              <dt>Constructor</dt>
              <dd>{template.constructor}</dd>
            </div>
            <div>
              <dt>Operations</dt>
              <dd>{template.operations}</dd>
            </div>
          </dl>
          <details>
            <summary>Solidity source</summary>
            <pre className="pc-code">
              <code>{template.source}</code>
            </pre>
          </details>
          <p className="pc-muted">{template.instructions}</p>
          {templateReady && snapshot && (
            <p className="pc-muted">
              {!snapshot.available
                ? snapshot.reason || "Verified endpoints unavailable."
                : session.chainId !== 31338
                  ? "Select Local destination and authenticate to deploy."
                  : "The wallet approves each transaction. These contracts are experimental."}
            </p>
          )}
          <button
            className="pc-button"
            disabled={busy || !canWrite || !templateReady}
            onClick={() => void perform("deploy")}
          >
            Preview deployment
          </button>
          {txReview}
          {templateReady && (
            <details open={!!hash || undefined}>
              <summary>Verify a deployment transaction</summary>
              <div className="pc-stack">
                <label className="pc-field">
                  Transaction hash
                  <input
                    value={hash}
                    spellCheck={false}
                    onChange={(e) => setHash(e.target.value)}
                    placeholder="0x…"
                  />
                </label>
                <button
                  className="pc-button"
                  disabled={busy || !canWrite || !/^0x[\da-f]{64}$/i.test(hash)}
                  onClick={() => void perform("confirm")}
                >
                  Verify deployment
                </button>
              </div>
            </details>
          )}
        </section>
      )}
      {snapshot && tab === "Interaction" && (
        <section className="pc-panel pc-stack">
          <h2>Contract interaction</h2>
          <label className="pc-field">
            Verified contract
            <select
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setParameter("");
                reset();
              }}
            >
              <option value="">Select a deployment</option>
              {snapshot?.deployments.map((d) => (
                <option key={d.tx} value={d.address}>
                  {d.kind} · {shortHex(d.address)}
                </option>
              ))}
            </select>
          </label>
          {!deployment ? (
            <p className="pc-empty">
              Choose one of your confirmed local deployments to inspect its encrypted state references.
            </p>
          ) : (
            <>
              <dl className="pc-details">
                <div>
                  <dt>Network</dt>
                  <dd>Local destination · {deployment.chainId}</dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>
                    <code>{deployment.address}</code>
                  </dd>
                </div>
                <div>
                  <dt>Explorer</dt>
                  <dd>No public explorer for this local chain</dd>
                </div>
                <div>
                  <dt>Verified deployment transaction</dt>
                  <dd>
                    <code>{deployment.tx}</code>
                  </dd>
                </div>
              </dl>
              {deployment.kind === "CrossChainReceiver" && (
                <label className="pc-field">
                  Gateway message ID
                  <input
                    value={parameter}
                    onChange={(e) => {
                      setParameter(e.target.value);
                      reset();
                    }}
                    placeholder="0x…"
                  />
                </label>
              )}
              <button
                className="pc-button"
                disabled={
                  busy ||
                  !snapshot?.available ||
                  (deployment.kind === "CrossChainReceiver" && !/^0x[\da-f]{64}$/i.test(parameter))
                }
                onClick={() => void perform("inspect")}
              >
                Read encrypted state
              </button>
              {output && <pre className="pc-code">{output}</pre>}
              {deployment.kind === "EncryptedCounter" && (
                <>
                  <label className="pc-field">
                    Write function
                    <select
                      value={interaction}
                      onChange={(e) => {
                        setInteraction(e.target.value as "applyAddition" | "rotate");
                        setParameter("");
                        reset();
                      }}
                    >
                      <option value="applyAddition">Apply encrypted addition</option>
                      <option value="rotate">Set trusted evaluator</option>
                    </select>
                  </label>
                  <label className="pc-field">
                    {interaction === "rotate"
                      ? "New trusted evaluator"
                      : "Completed Gateway addition · message ID"}
                    <input
                      value={parameter}
                      onChange={(e) => {
                        setParameter(e.target.value);
                        reset();
                      }}
                      placeholder="0x…"
                    />
                  </label>
                  {interaction === "applyAddition" && (
                    <p className="pc-muted">
                      The first confirmed addition initializes the counter. For later updates, use the Engine
                      payload API to pass the current output ciphertext and a new encrypted operand under the
                      same key, then send that addition through Gateway. The signing wallet must be the
                      counter’s evaluator.
                    </p>
                  )}
                  <button
                    className="pc-button"
                    disabled={
                      busy ||
                      !canWrite ||
                      (interaction === "rotate"
                        ? !isAddress(parameter)
                        : !/^0x[0-9a-fA-F]{64}$/.test(parameter))
                    }
                    onClick={() => void perform(interaction)}
                  >
                    {interaction === "rotate" ? "Preview evaluator change" : "Preview state update"}
                  </button>
                  {txReview}
                  {hash && (
                    <button
                      className="pc-button"
                      disabled={busy}
                      onClick={() =>
                        void perform(interaction === "rotate" ? "confirmInteraction" : "confirmAddition")
                      }
                    >
                      Confirm interaction
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </section>
      )}
      {notice && (
        <p role="status" className="pc-status">
          {notice}
        </p>
      )}
    </div>
  );
}
