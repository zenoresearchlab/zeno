import type { ReactNode } from "react";
import { SiteHeader, SiteProvider } from "../site-interactions";
import { SiteFooter } from "../site-footer";
import styles from "./documentation.module.css";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return <SiteProvider>
    <a className="skip-link" href="#main">Skip to article</a>
    <div className={styles.surface}><div className={styles.shell}>
      <SiteHeader currentPage="docs"/>
      <noscript><style>{`#doc-browse,#doc-contents{display:block}.${styles.mobileControls},.${styles.search}{display:none}`}</style></noscript>
      {children}
      <SiteFooter/>
    </div></div>
  </SiteProvider>;
}
