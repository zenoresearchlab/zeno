import Link from "next/link";
import type { ReactNode } from "react";
import { ZenoLogo } from "@/app/zeno-logo";
import { Icon } from "@/components/dashboard/ui";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import { AccessIllustration } from "./access-illustration";
import styles from "./wallet-access.module.css";

export function EntryFrame({ children, network }: { children: ReactNode; network: ProtocolNetwork }) {
  return (
    <div className={styles.entry}>
      <header className={styles.header}>
        <div className={styles.identity}>
          <Link href="/" aria-label="ZENO home" className={styles.brand}><ZenoLogo /></Link>
          <span className={styles.workspace}>Workspace</span>
        </div>
        <Link href="/docs" className={styles.docs}><Icon name="docs" /> Documentation</Link>
      </header>
      <main className={styles.main}>
        <div className={styles.body}>
          <section className={styles.form} aria-labelledby="zeno-access-title">
            <p className={styles.eyebrow}>Wallet access</p>
            <h1 id="zeno-access-title">Enter the <span>confidential layer<span className={styles.period}>.</span></span></h1>
            <p className={styles.lede}>Sign in to manage confidential assets and run encrypted computations.</p>
            {children}
          </section>
          <AccessIllustration networkName={network.name} chainId={network.id} />
        </div>
      </main>
    </div>
  );
}
