"use client";

import { useState } from "react";
import { sdkExample } from "@/lib/zeno-content";

export function DeveloperExample() {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(sdkExample); setCopied(true); setFailed(false); }
    catch { setFailed(true); }
  }
  return <figure className="code-example">
    <div className="code-toolbar"><span>workflow.ts</span><button type="button" onClick={copy}>{copied ? "Copied" : "Copy example"}</button></div>
    <pre tabIndex={0} aria-label="Proposed ZENO TypeScript API"><code>{sdkExample}</code></pre>
    <figcaption><span className="proposed-label">Proposed API example</span><span>The SDK is not implemented. This example is illustrative and cannot be executed.</span></figcaption>
    {failed && <p className="copy-feedback" role="status">Clipboard access is unavailable. Select the example to copy it manually.</p>}
  </figure>;
}
