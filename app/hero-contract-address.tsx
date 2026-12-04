"use client";

import { useEffect, useState } from "react";
import styles from "./landing.module.css";

const address = "0xd5259ae73432cdd3b528ad14966d112a119fcd9d";

export function HeroContractAddress() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setMessage("Copied");
    } catch {
      setMessage("Select the address to copy it.");
    }
  }

  return (
    <dl className={styles.contractAddress}>
      <dt>Contract address</dt>
      <dd>
        <code>{address}</code>
        <button type="button" aria-label="Copy contract address" onClick={copyAddress}>Copy</button>
        <span role="status">{message}</span>
      </dd>
    </dl>
  );
}
