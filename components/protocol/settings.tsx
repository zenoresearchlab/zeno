"use client";
import Link from "next/link";
import { dateTime } from "@/components/dashboard/ui";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { NetworkConnectivity } from "./overview";
import { useConsole } from "./shell";

export function ProtocolSettings() {
  const { session, disconnect } = useProtocolWallet();
  const { refresh } = useConsole();
  const expiresAt = new Date(session.expiresAt).toISOString();
  return <div className="pc-stack">
    <header className="pc-intro"><p className="pc-kicker">Workspace</p><h1>Settings</h1><p>Review your wallet session and configured network connections.</p></header>
    <section className="pc-panel"><h2>Authenticated session</h2><dl className="pc-facts">
      <div><dt>Wallet</dt><dd><code>{session.address}</code></dd></div>
      <div><dt>Chain ID</dt><dd>{session.chainId}</dd></div>
      <div><dt>Expires</dt><dd><time dateTime={expiresAt}>{dateTime(expiresAt)} UTC+08:00</time></dd></div>
    </dl><button className="pc-button" onClick={() => void disconnect()}>Disconnect Wallet</button></section>
    <section className="pc-panel"><h2>Network connections</h2><NetworkConnectivity /><button className="pc-button" onClick={refresh}>Check connections</button></section>
    <p className="pc-muted"><Link href="/docs/security#actors">Protocol trust assumptions</Link> · <Link href="/docs/features">Dashboard feature guide</Link></p>
  </div>;
}
