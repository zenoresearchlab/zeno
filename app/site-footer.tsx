import Link from "next/link";
import { ZenoLogo } from "./zeno-logo";
import { ContactButton } from "./site-interactions";
import { OfficialXLink } from "./official-x-link";
import styles from "./site-chrome.module.css";

export function SiteFooter() {
  return <footer className={styles.footer}>
    <div className={styles.footerMain}>
      <div>
        <Link className={styles.brand} href="/" aria-label="ZENO home"><ZenoLogo /></Link>
        <p>Confidential Interoperability Protocol</p>
      </div>
      <nav className={styles.footerNav} aria-label="Footer navigation">
        <Link href="/#protocol">Protocol</Link>
        <Link href="/#technology">Architecture</Link>
        <Link href="/docs">Documentation</Link>
        <Link href="/changelog">Changelog</Link>
        <Link href="/dashboard/engine">Engine</Link>
        <ContactButton>Get in touch</ContactButton>
      </nav>
    </div>
    <div className={styles.footerBottom}>
      <span>© 2026 ZENO. All rights reserved.</span>
      <OfficialXLink showHandle />
    </div>
  </footer>;
}
