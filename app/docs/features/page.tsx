import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/dashboard/ui";
import { SiteFooter } from "@/app/site-footer";
import { SiteHeader, SiteProvider } from "@/app/site-interactions";
import docs from "../documentation.module.css";
import { applicationFeatures, developerFeatures, settingsFeatures } from "./modules";
import { workspaceFeatures } from "./workspace";
import type { FeatureGuide } from "./guide-types";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "Dashboard feature guide | ZENO Docs",
  description: "Use ZENO’s developer dashboard to run encrypted arithmetic, trace local cross-chain requests, deploy contracts, and integrate the repository SDK.",
};

const groups = [
  { id: "workspace", previousId: "ruang-kerja", name: "Workspace", entries: workspaceFeatures },
  { id: "applications", previousId: "aplikasi", name: "Assets, messaging and contracts", entries: applicationFeatures },
  { id: "developer-tools", previousId: "pengembang", name: "Developer tools", entries: developerFeatures },
  { id: "settings", previousId: "pengaturan", name: "Settings", entries: settingsFeatures },
];

function GuideLinks() {
  return <>
    {groups.map(group => (
      <div key={group.id} className={styles.indexGroup}>
        <a className={styles.indexTitle} href={`#${group.id}`}>{group.name}</a>
        <ul>
          {group.entries.map(feature => (
            <li key={feature.id}><a href={`#${feature.id}`}>{feature.name}</a></li>
          ))}
        </ul>
      </div>
    ))}
    <a className={styles.indexTitle} href="#dashboard-controls">Dashboard controls</a>
  </>;
}

function FeatureArticle({ feature }: { feature: FeatureGuide }) {
  return (
    <article className={styles.feature} id={feature.id} aria-labelledby={`heading-${feature.id}`}>
      {feature.aliases?.map(id => <span id={id} key={id} aria-hidden="true" />)}
      <header className={styles.featureTitle}>
        <span className={styles.icon}><Icon name={feature.icon} /></span>
        <h3 id={`heading-${feature.id}`}>{feature.name}</h3>
        <span className={styles.status}>{feature.status}</span>
      </header>
      <p className={styles.purpose}>{feature.purpose}</p>
      <ol className={styles.steps}>
        {feature.steps.map(step => <li key={step}>{step}</li>)}
      </ol>
      {feature.note && <p className={styles.note}>{feature.note}</p>}
      <Link className={styles.openFeature} href={feature.route}>Open {feature.name}</Link>
    </article>
  );
}

export default function FeatureGuidePage() {
  return (
    <SiteProvider>
      <a className="skip-link" href="#main">Skip to the guide</a>
      <div className={docs.surface}>
        <div className={docs.shell}>
          <SiteHeader currentPage="docs" />
          <main id="main" className={styles.guide}>
            <div className={styles.intro}>
              <div>
                <nav className={styles.breadcrumb} aria-label="Breadcrumb">
                  <Link href="/docs">Docs</Link><span aria-hidden="true">/</span><span aria-current="page">Feature guide</span>
                </nav>
                <h1>Dashboard feature guide</h1>
                <p className={styles.lead}>Manage confidential mock USDC in ZENO App. Use ZENO Console to run an encrypted calculation, trace a cross-chain message, or inspect a contract.</p>
              </div>
              <aside className={styles.example} aria-labelledby="compute-example-title">
                <div className={styles.exampleTitle}><Icon name="compute" /><h2 id="compute-example-title">Your first encrypted sum</h2></div>
                <p className={styles.equation}>24 <span>+</span> 18 <span>=</span> <strong>42</strong></p>
                <p>Sign in, enter 24 and 18, and choose addition. Select <b>Execute Encrypted Computation</b>, then <b>Decrypt Result</b> in the same tab.</p>
                <Link className={styles.try} href="/dashboard/engine">Open Engine</Link>
              </aside>
            </div>
            <div className={styles.layout}>
              <nav className={styles.index} aria-label="Guide contents">
                <p className={styles.indexHeading}>Contents</p>
                <GuideLinks />
              </nav>
              <details className={styles.mobileIndex}>
                <summary>Guide contents</summary>
                <nav aria-label="Guide contents"><GuideLinks /></nav>
              </details>
              <div className={styles.body}>
                {groups.map(group => (
                  <section className={styles.section} key={group.id} id={group.previousId} aria-labelledby={group.id}>
                    <h2 id={group.id}>{group.name}</h2>
                    {group.entries.map(feature => <FeatureArticle key={feature.id} feature={feature} />)}
                  </section>
                ))}
                <section className={styles.section} id="kontrol-dashboard" aria-labelledby="dashboard-controls">
                  <h2 id="dashboard-controls">Dashboard controls</h2>
                  <dl className={styles.controls}>
                    <div><dt>Navigation</dt><dd>Use the sidebar or mobile menu to switch between Overview, Gateway, Engine, Contracts, SDK, and Settings.</dd></div>
                    <div><dt>Recent activity</dt><dd>Open Overview to inspect activity associated with the authenticated wallet.</dd></div>
                    <div><dt>Networks and wallets</dt><dd>Use the wallet network selector to change networks. Confirm the switch and authenticate on the selected chain before starting a chain-specific operation.</dd></div>
                    <div><dt>Session expiry</dt><dd>Open Settings to see when your session expires. Sign the wallet challenge again when prompted.</dd></div>
                  </dl>
                  <a className={styles.openFeature} href="#main">Back to the top</a>
                </section>
              </div>
            </div>
          </main>
          <SiteFooter />
        </div>
      </div>
    </SiteProvider>
  );
}
