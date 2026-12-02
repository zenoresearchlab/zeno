"use client";

import { useState } from "react";
import { sdkExample } from "@/lib/zeno-content";

export function DeveloperExample() {
  const [copyState, setCopyState] = useState<"ready" | "copied" | "failed">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(sdkExample);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }
  return <figure className="code-example">
    <div className="code-toolbar"><span>Repository SDK · TypeScript</span><button type="button" onClick={copy} aria-live="polite">{copyState === "copied" ? "Copied" : "Copy example"}</button></div>
    <pre tabIndex={0} aria-label="ZENO repository SDK example"><code>{sdkExample}</code></pre>
    <figcaption>After wallet sign-in, the Engine adds two encrypted integers. The originating browser tab decrypts the result to 42.</figcaption>
    {copyState === "failed" && <p className="copy-feedback" role="status">Clipboard access is unavailable. Select the example to copy it manually.</p>}
  </figure>;
}
