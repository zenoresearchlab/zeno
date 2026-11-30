import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/dashboard/ui";
import { modules } from "@/lib/dashboard/model";
import { SiteFooter } from "@/app/site-footer";
import { SiteHeader, SiteProvider } from "@/app/site-interactions";
import docs from "../documentation.module.css";
import { applicationFeatures, developerFeatures, settingsFeatures } from "./modules";
import { workspaceFeatures } from "./workspace";
import type { FeatureGuide } from "./guide-types";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "Dashboard feature guide | ZENO Docs",
  description: "Learn how to use every Zeno dashboard feature, from running your first Compute simulation to inspecting receipts and checking your network.",
};

const groups = [
  { id: "workspace", previousId: "ruang-kerja", name: "Workspace", entries: workspaceFeatures },
  { id: "applications", previousId: "aplikasi", name: "Applications", entries: applicationFeatures },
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
  const dashboardModule = modules.find(item => (item.path ? `/app/${item.path}` : "/app") === feature.route);
  return (
    <article className={styles.feature} id={feature.id} aria-labelledby={`heading-${feature.id}`}>
      <header className={styles.featureTitle}>
        <span className={styles.icon}><Icon name={dashboardModule?.icon ?? "docs"} /></span>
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
                <p className={styles.lead}>Explore each dashboard tool, follow a worked example, and see which features you can use today.</p>
              </div>
              <aside className={styles.example} aria-labelledby="compute-example-title">
                <div className={styles.exampleTitle}><Icon name="compute" /><h2 id="compute-example-title">Your first Compute simulation</h2></div>
                <p className={styles.equation}>24 <span>+</span> 18 <span>=</span> <strong>42</strong></p>
                <p>Keep the example inputs and select <b>Run simulation</b>. Choose <b>Reveal example result</b> to see the sum. You can try this without connecting a wallet.</p>
                <Link className={styles.try} href="/app/compute">Try Compute</Link>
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
                    <div><dt>Navigation and search</dt><dd>Use the sidebar to switch pages. On a phone, open the menu in the top left. Select the search icon or press <kbd>Ctrl K</kbd> or <kbd>⌘ K</kbd> to find tools and saved policies. Press <kbd>Esc</kbd> to close search.</dd></div>
                    <div><dt>Notifications</dt><dd>Select the bell to see the status and time of recent jobs recorded in this browser.</dd></div>
                    <div><dt>Networks and wallets</dt><dd>Choose a workspace network from the toolbar or mobile menu. Select <b>Connect wallet</b> to read the public address from an installed EVM wallet. To use the same network in your wallet, open the wallet menu and confirm the network switch.</dd></div>
                    <div><dt>Appearance</dt><dd>Select the moon or sun icon to switch between light and dark themes. You can also set the theme in Preferences.</dd></div>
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
