"use client";

import { useEffect, useRef, useState } from "react";
import styles from "../documentation.module.css";

type Language = "typescript" | "shell" | "text" | "solidity";
const labels = { typescript: "TypeScript", shell: "Shell", text: "Text", solidity: "Solidity" };
const tokens = /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|\b(?:async|await|const|let|import|export|from|function|return|type|if|throw|new|for|of|interface|contract|public|view|external|returns|npm|node|git)\b|\b\d+n?\b)/g;

export function CodeBlock({ code, language }: { code: string; language: Language }) {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setMessage("Copied");
    } catch {
      setMessage("Select the code to copy");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 2500);
  }
  const text = language === "text" ? code : code.split(tokens).map((part, i) => {
    if (i % 2 === 0) return part;
    const color = part.startsWith("//") || part.startsWith("#") ? styles.comment
      : /^["'`]/.test(part) ? styles.literal : styles.keyword;
    return <span key={i} className={color}>{part}</span>;
  });
  return <div className={styles.codeBlock}>
    <div><span>{labels[language]}</span><button type="button" onClick={copy} aria-label="Copy code">Copy</button></div>
    <span className={styles.copyStatus} role="status">{message}</span>
    <pre tabIndex={0} role="region" aria-label={`${labels[language]} example`}><code>{text}</code></pre>
  </div>;
}
