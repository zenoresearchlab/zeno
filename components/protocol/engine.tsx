"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { useConsole } from "./shell";
import {
  decryptExecution,
  engineFetch,
  executePreparedInputs,
  hasDisclosureKey,
  prepareEncryptedInputs,
} from "@zenoresearchlab/sdk/engine/client";
import {
  engineContextId,
  engineOperations,
  inputValue,
  type EngineExecution,
  type EngineHistory,
  type EngineOperation,
} from "@zenoresearchlab/sdk/engine/types";
import styles from "./engine.module.css";

const tabs = ["Compute", "Executions", "Ciphertexts"] as const;
const short = (value: string) => (value.length > 21 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value);
const errorText = (error: unknown) => (error instanceof Error ? error.message : "Engine request failed.");

export function EnginePanel() {
  const { session } = useProtocolWallet();
  const executionId = useSearchParams().get("execution");
  return session ? <EngineWorkspace key={session.address + (executionId ?? "")} address={session.address} executionId={executionId} /> : null;
}

function EngineWorkspace({ address, executionId }: { address: string; executionId: string | null }) {
  const { overview } = useConsole();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Compute");
  const [a, setA] = useState("17"),
    [b, setB] = useState("25");
  const [operation, setOperation] = useState<EngineOperation>("add");
  const [history, setHistory] = useState<EngineHistory | null>(null);
  const [current, setCurrent] = useState<EngineExecution | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<number | null>(null);
  const [canRead, setCanRead] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    engineFetch<EngineHistory>("/api/protocol/engine")
      .then(async (records) => {
        if (!live) return;
        setHistory(records);
        if (executionId && refresh === 0) {
          const match = records.executions.find((row) => row.id === executionId)
            ?? await engineFetch<EngineExecution>(`/api/protocol/engine?execution=${encodeURIComponent(executionId)}`);
          if (live) setCurrent(match);
        }
      })
      .catch((failure) => {
        if (live) setError(errorText(failure));
      });
    return () => {
      live = false;
    };
  }, [address, executionId, refresh]);
  useEffect(() => {
    let live = true;
    if (current)
      hasDisclosureKey(address, current.keyId)
        .then((available) => {
          if (live) setCanRead(available);
        })
        .catch(() => {
          if (live) setCanRead(false);
        });
    return () => {
      live = false;
    };
  }, [address, current]);

  async function run(event: FormEvent) {
    event.preventDefault();
    if (busy || overview?.engineAvailable === false) return;
    setError("");
    setResult(null);
    setCurrent(null);
    setCanRead(false);
    try {
      if (!/^\d{1,3}$/.test(a) || !/^\d{1,3}$/.test(b))
        throw new Error("Both inputs must be integers from 0 through 255.");
      const left = inputValue(Number(a)),
        right = inputValue(Number(b));
      setBusy("Encrypting in this tab…");
      const prepared = await prepareEncryptedInputs(address, left, right, operation);
      setBusy("Evaluating ciphertexts…");
      const execution = await executePreparedInputs(prepared.payloadId);
      setCurrent(execution);
      if (execution.status === "failed")
        setError("The evaluator could not complete this operation. The failed execution was recorded.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
      setRefresh((n) => n + 1);
    }
  }

  async function disclose() {
    if (!current || busy) return;
    setError("");
    setBusy("Decrypting in this tab…");
    try {
      setResult(await decryptExecution(address, current));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
    }
  }

  const selectedCt = current ? history?.ciphertexts.filter((ct) => ct.ref === current.outputRef) : [];
  return (
    <section className="pc-stack">
      <header className="pc-intro">
        <p className="pc-kicker">ZENO ENGINE</p>
        <h1>Compute without disclosure.</h1>
        <p>
          Execute supported operations on encrypted inputs. The evaluator receives ciphertexts and the signing
          wallet’s address.
        </p>
      </header>
      <div className="pc-tabs" aria-label="Engine views">
        {tabs.map((name) => (
          <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {tab === "Compute" && (
        <div className="pc-grid">
          <form className="pc-panel pc-stack" onSubmit={run}>
            <h2>Input values</h2>
            <div className={styles.fields}>
              {(["A", "B"] as const).map((name, i) => (
                <label className="pc-field" key={name}>
                  Input {name}
                  <input
                    required
                    type="number"
                    min={0}
                    max={255}
                    step={1}
                    inputMode="numeric"
                    value={i ? b : a}
                    onChange={(event) => (i ? setB : setA)(event.target.value)}
                  />
                </label>
              ))}
            </div>
            <label className="pc-field">
              Operation
              <select
                value={operation}
                onChange={(event) => setOperation(event.target.value as EngineOperation)}
              >
                {Object.entries(engineOperations).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <h3>Unsigned 8-bit inputs</h3>
              <p className="pc-muted">
                Enter 0–255 for each value. One operation produces an exact signed integer from −255 through
                65,025 within the BFV plaintext modulus of 1,032,193.
              </p>
            </div>
            <button className="pc-button pc-primary" disabled={!!busy || overview?.engineAvailable === false} type="submit">
              Execute Encrypted Computation
            </button>
            {overview?.engineAvailable === false && (
              <p role="status">{overview.historyError || "The encrypted evaluator is unavailable. "} <a href="/docs/status">Check service status</a></p>
            )}
            <p className="pc-muted">
              The decryption key stays in this tab’s memory. Reloading or disconnecting clears it. You can
              still inspect execution metadata afterwards.
            </p>
          </form>
          <div className="pc-panel pc-stack">
            <h2>Execution</h2>
            <dl className={styles.details}>
              <div>
                <dt>Environment</dt>
                <dd>Server BFV evaluator · experimental</dd>
              </div>
              <div>
                <dt>Encryption</dt>
                <dd>Microsoft SEAL BFV · 128-bit parameters</dd>
              </div>
              <div>
                <dt>Context</dt>
                <dd>
                  <code>{engineContextId}</code>
                </dd>
              </div>
              <div>
                <dt>Operation</dt>
                <dd>{engineOperations[current?.operation ?? operation]}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd role="status">{busy || current?.status || "Ready"}</dd>
              </div>
              {current && (
                <>
                  <div>
                    <dt>Execution ID</dt>
                    <dd>
                      <code>{current.id}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Key identifier</dt>
                    <dd>
                      <code>{current.keyId}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Output reference</dt>
                    <dd>
                      <code>{current.outputRef ?? "Unavailable"}</code>
                    </dd>
                  </div>
                  {!!selectedCt?.length && (
                    <div>
                      <dt>Output size</dt>
                      <dd>{selectedCt[0].bytes.toLocaleString()} bytes</dd>
                    </div>
                  )}
                  <div>
                    <dt>Evaluation time</dt>
                    <dd>{current.durationMs ?? "—"} ms</dd>
                  </div>
                </>
              )}
            </dl>
            <button
              className="pc-button"
              disabled={!current || current.status !== "completed" || !canRead || !!busy}
              onClick={disclose}
            >
              Decrypt Result
            </button>
            {current && !canRead && !busy && (
              <p className="pc-muted">
                Decryption requires the same tab and wallet that encrypted these inputs.
              </p>
            )}
            {result !== null && (
              <output className={styles.result} aria-live="polite">
                Decrypted result <strong>{result.toLocaleString()}</strong>
              </output>
            )}
          </div>
        </div>
      )}
      {tab === "Executions" && (
        <div className="pc-panel pc-stack">
          <h2>Execution history</h2>
          {!history ? (
            <p role="status">{error ? "Execution history unavailable." : "Loading executions…"}</p>
          ) : !history.executions.length ? (
            <p className="pc-empty">No encrypted executions for this wallet yet.</p>
          ) : (
            <div className={styles.scroller}>
              <table className="pc-table">
                <thead>
                  <tr>
                    {[
                      "Execution",
                      "Operation",
                      "Inputs",
                      "Output",
                      "Status",
                      "Duration",
                      "Message",
                      "Created",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.executions.map((job) => (
                    <tr key={job.id}>
                      <td>
                        <button
                          className={styles.rowLink}
                          title={job.id}
                          onClick={() => {
                            setCurrent(job);
                            setCanRead(false);
                            setResult(null);
                            setError("");
                            setTab("Compute");
                          }}
                        >
                          {short(job.id)}
                        </button>
                      </td>
                      <td>{engineOperations[job.operation]}</td>
                      <td>
                        {job.inputRefs.map((ref, i) => (
                          <code key={i} title={ref}>
                            {short(ref)}
                            <br />
                          </code>
                        ))}
                      </td>
                      <td title={job.outputRef ?? undefined}>{job.outputRef ? short(job.outputRef) : "—"}</td>
                      <td>{job.status}</td>
                      <td>{job.durationMs} ms</td>
                      <td title={job.messageId ?? undefined}>
                        {job.messageId ? short(job.messageId) : "Direct"}
                      </td>
                      <td>{new Date(job.at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {tab === "Ciphertexts" && (
        <div className="pc-panel pc-stack">
          <h2>Ciphertext inspector</h2>
          <p className="pc-muted">
            References are SHA-256 digests of the serialized BFV ciphertext. Disclosure requires this wallet’s
            local encryption key.
          </p>
          {!history ? (
            <p role="status">{error ? "Ciphertext history unavailable." : "Loading ciphertexts…"}</p>
          ) : !history.ciphertexts.length ? (
            <p className="pc-empty">Ciphertexts you register with the Engine or Gateway will appear here.</p>
          ) : (
            <div className={styles.scroller}>
              <table className="pc-table">
                <thead>
                  <tr>
                    {[
                      "Ciphertext reference",
                      "Role",
                      "Type",
                      "Encryption context",
                      "Key ID",
                      "Bytes",
                      "Access policy",
                      "Receiver contract",
                      "Created",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.ciphertexts.map((ct, i) => (
                    <tr key={ct.ref + i}>
                      <td>
                        <code className={styles.identifier} title={ct.ref} tabIndex={0}>{ct.ref}</code>
                      </td>
                      <td>{ct.kind}</td>
                      <td>{ct.kind === "Result" ? "Integer" : "uint8"}</td>
                      <td>
                        <code>{ct.contextId}</code>
                      </td>
                      <td>
                        <code className={styles.identifier} title={ct.keyId} tabIndex={0}>{ct.keyId}</code>
                      </td>
                      <td>{ct.bytes.toLocaleString()}</td>
                      <td>
                        <code className={styles.identifier} title={ct.owner} tabIndex={0}>{ct.owner}</code>
                      </td>
                      <td>
                        {ct.receiver ? (
                          <code className={styles.identifier} title={ct.receiver} tabIndex={0}>{ct.receiver}</code>
                        ) : ct.messageId ? "Receiver unavailable" : "Direct"}
                      </td>
                      <td>{new Date(ct.at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
