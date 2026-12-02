import type { Metadata } from "next";
import { changelogSnapshot } from "@/lib/changelog-snapshot";
import { repositoryUrl } from "@/lib/github-repository";
import { SiteFooter } from "../site-footer";
import { SiteHeader, SiteProvider } from "../site-interactions";
import { ChangelogFeed } from "./feed";
import styles from "./changelog.module.css";

export const metadata: Metadata = {
  title: "Changelog — ZENO",
  description: "Follow pushes, merges, and branch changes in the Zeno repository.",
};

export default function ChangelogPage() {
  return (
    <SiteProvider>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className={styles.surface}>
        <div className={styles.shell}>
          <SiteHeader currentPage="changelog" />
          <main id="main" className={styles.main}>
            <header className={styles.intro}>
              <div>
                <h1>Changelog<span>.</span></h1>
                <p>Follow pushes, merges, and branch changes in the Zeno repository.</p>
              </div>
              <a className={styles.historyLink} href={`${repositoryUrl}/activity`}>View history on GitHub</a>
            </header>
            <ChangelogFeed initialEntries={changelogSnapshot} />
          </main>
          <SiteFooter />
        </div>
      </div>
    </SiteProvider>
  );
}
