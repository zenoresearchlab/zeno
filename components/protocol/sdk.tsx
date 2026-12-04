"use client";

import Link from "next/link";
import { useState } from "react";
import { repositoryUrl } from "@/lib/github-repository";
import project from "@/package.json";

const samples = {
  "Confidential assets": `const client = await connectProtocolClient();
const assets = client.assets;
const state = await assets.snapshot();
const preview = await assets.prepare(state, {
  kind: "send", amount: "2.5", recipient: recipientAddress
});
// Show the recipient and fee before the user confirms.
if (preview.quote && userConfirmed) {
  const tx = await assets.sign(provider, state, preview.quote, "request", preview.operation);
  const receipt = await assets.resume(preview.operation.id, tx);
  // Resume the same ID to continue pending settlement.
}`,
  "Encrypted arithmetic": `const client = await connectProtocolClient();
const payload = await client.encrypt(17, 25, "add");
const job = await client.execute(payload.payloadId);
if (job.status === "completed") {
  const total = await client.decrypt(job);
}`,
  "Cross-chain request": `const payload = await client.encrypt(17, 25, "add");
const prepared = await client.prepareMessage(payload.payloadId);
// Review feeWei and the destination before opening your wallet.
const tx = await client.signSource(prepared, provider);
const { message } = await client.resume(prepared.message.id, tx);
// Resume the same ID if the receipt is still pending.`,
  "Contract read": `const { deployments } = await client.contracts();
const counter = deployments.find(d => d.kind === "EncryptedCounter");
if (counter) {
  const state = await client.inspectContract(counter.address);
}`,
  "Authorized disclosure": `const { executions } = await client.history();
const job = executions.find(item => item.id === executionId);
if (job && job.status === "completed") {
  const total = await client.decrypt(job);
}`,
  "Error handling": `try {
  const receipt = await client.resume(messageId);
  if (receipt.message.status === "Retryable") {
    // Retry this ID after connectivity recovers.
  }
} catch (error) {
  showError(error instanceof Error ? error.message : "Request failed");
}`,
};

function Snippet({ code, language = "TypeScript" }: { code: string; language?: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(code); setStatus("Copied"); }
    catch { setStatus("Select the code to copy it."); }
  }
  const tokens = code.split(/(\/\/[^\n]*|"(?:[^"\\]|\\.)*"|\b(?:const|await|if|import|from|try|catch|new|throw|return|instanceof)\b)/g);
  return <div><div className="pc-code-head"><span>{language}</span>
    <button type="button" className="pc-button" onClick={() => void copy()} aria-live="polite">{status || "Copy code"}</button></div>
    <pre className="pc-code" tabIndex={0}><code>{tokens.map((token,i) => i % 2 ? <span key={i} className={token.startsWith("//") ? "comment" : token.startsWith('"') ? "str" : "keyword"}>{token}</span> : token)}</code></pre></div>;
}
const api = [
  ["connectProtocolClient()", "Read the active, authenticated wallet session and initialize a same-origin browser client."],
  ["encrypt(a, b, operation)", "Encrypt two unsigned 8-bit integers in the current tab and register their ciphertexts. Returns payloadId and its commitment."],
  ["execute(payloadId)", "Evaluate a direct addition, subtraction, or multiplication and return the execution record."],
  ["gateway()", "Read verified route configuration, wallet-owned messages, and authorized result retrievals."],
  ["prepareMessage(payloadId, mode?, receiver?)", "Bind a sealed payload to the verified route and request a source transaction and fee quote."],
  ["signSource(prepared, provider)", "Check the current EIP-1193 account and chain, then request user signature for the quoted transaction."],
  ["resume(messageId, submittedTx?)", "Reconcile confirmed chain events and continue the same request. Pass the wallet’s transaction hash to track a pending submission."],
  ["contracts() / inspectContract(address, parameter?)", "List verified deployments owned by the wallet and read supported contract state."],
  ["history() / decrypt(execution)", "Read execution history and decrypt an authorized result using its original tab-local BFV key."],
  ["assets.snapshot() / assets.reveal()", "Read public balances, verified deployment and activity. Explicitly request the signed-in wallet’s confidential balance."],
  ["assets.prepare(state, intent) / assets.quote(id)", "Prepare a mock asset operation on the connected deployment, or reopen its fee and exact allowance quote. Confidential amounts are sealed before submission."],
  ["assets.sign(provider, state, quote, stage, operation, reviewedAmount?) / assets.resume(id, hash?)", "Sign a reviewed transaction on the verified network. Pass the displayed amount for approvals, deposits and redemptions. Reconcile the same operation through final settlement."],
  ["assets.operatorQuote(id) / assets.signSettlement(provider, state, quote, operation)", "In wallet settlement mode, the authenticated Robinhood operator reviews one finalized source request, its vault and maximum gas fee, then confirms the encrypted balance transition in the wallet."],
  ["assets.grant(id, reader, purpose, expiresAt) / assets.details(id) / assets.revoke(id, reader)", "Authorize one wallet to read a specific operation amount until expiry. Revoke future access by specifying the same operation and wallet."],
];

export function SdkPanel() {
  const [tab,setTab] = useState("Quickstart");
  const [sample,setSample] = useState<keyof typeof samples>("Encrypted arithmetic");
  return <div className="pc-stack">
    <header className="pc-intro"><p className="pc-kicker">ZENO SDK</p><h1>Build with programmable confidentiality.</h1>
      <p>Integrate encrypted computation and confidential cross-chain communication into your applications through a unified developer interface.</p></header>
    <nav className="pc-tabs" aria-label="SDK sections">{["Quickstart","Examples","API Reference"].map(t =>
      <button key={t} type="button" aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav>
    {tab==="Quickstart" && <>
      <section className="pc-panel pc-stack"><h2>Run the repository client</h2><p className="pc-muted">The browser client ships with workspace v{project.version} in <code>lib/sdk/client.ts</code>. Install the repository dependencies with Node 24 or later.</p>
        <Snippet language="Shell" code={"npm ci\nnpm run dev"} />
        <p>Open the wallet screen and sign its one-time challenge. The client uses the resulting same-origin session. Select Robinhood Chain for public network reads, or Local source for a configured two-chain request.</p>
        <Snippet code={'import { connectProtocolClient } from "@/lib/sdk/client";\n\nconst client = await connectProtocolClient();\nconst { address, chainId } = client.session;'} /></section>
      <section className="pc-panel pc-stack"><h2>Your first encrypted computation</h2><Snippet code={samples["Encrypted arithmetic"]} />
        <p className="pc-muted">Keep this tab open through disclosure. The BFV key stays in browser memory and is separate from wallet signing keys.</p></section>
      <section className="pc-panel pc-stack"><h2>Your first cross-chain request</h2><p>Start the paired local test chains in one terminal. Start the workspace in a second terminal with the local networks enabled. Use the connected EIP-1193 wallet as <code>provider</code>.</p>
        <Snippet language="Shell · two terminals" code={"npm run gateway:local\n\nZENO_LOCAL_CHAINS=1 npm run dev"} /><Snippet code={samples["Cross-chain request"]} /></section>
    </>}
    {tab==="Examples" && <section className="pc-panel pc-stack"><label className="pc-field">Integration example<select value={sample} onChange={e=>setSample(e.target.value as keyof typeof samples)}>
      {Object.keys(samples).map(s=><option key={s}>{s}</option>)}</select></label><Snippet key={sample} code={samples[sample]} /></section>}
    {tab==="API Reference" && <section className="pc-panel"><h2>Browser client methods</h2><dl className="pc-facts">
      {api.map(([method,description])=><div key={method}><dt><code>{method}</code></dt><dd>{description}</dd></div>)}</dl></section>}
    <div className="pc-resource-links"><Link href="/docs/developers/sdk">Developer documentation</Link><a href={repositoryUrl} target="_blank" rel="noreferrer">GitHub repository</a></div>
  </div>;
}
