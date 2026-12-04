import Link from "next/link";
import { applicationFeatures, developerFeatures, settingsFeatures } from "../features/modules";
import { workspaceFeatures } from "../features/workspace";
import type { Article } from "./types";

const groups = [
  { id: "workspace", alias: "ruang-kerja", title: "Workspace", entries: workspaceFeatures },
  { id: "applications", alias: "aplikasi", title: "Assets, messaging and contracts", entries: applicationFeatures },
  { id: "developer-tools", alias: "pengembang", title: "Developer tools", entries: developerFeatures },
  { id: "settings", alias: "pengaturan", title: "Settings", entries: settingsFeatures },
];

export const featureGuide: Article = {
  slug: "features", title: "Dashboard feature guide", headline: "Using the App and Console.",
  summary: "Manage confidential mock USDC in ZENO Assets, then use the Console to run an encrypted calculation, trace a local message or inspect a contract.",
  sections: [
    ...groups.map(group => ({
      id: group.id, title: group.title,
      body: <><span id={group.alias} />{group.entries.map(feature => <div key={feature.id}>
        {feature.aliases?.map(alias => <span key={alias} id={alias}/>)}
        <h3 id={feature.id}><span id={`heading-${feature.id}`}>{feature.name}</span></h3>
        <p><strong>{feature.status}.</strong> {feature.purpose}</p>
        <ol>{feature.steps.map(step => <li key={step}>{step}</li>)}</ol>
        {feature.note && <p>{feature.note}</p>}
        <p><Link href={feature.route}>Open {feature.name}</Link></p>
      </div>)}</>,
    })),
    { id: "dashboard-controls", title: "Dashboard controls", body: <><span id="kontrol-dashboard"/>
      <p>Use the sidebar or mobile menu to switch between Console workspaces. Overview shows recent activity for the authenticated wallet. Changing chains requires a fresh wallet challenge. Settings shows the current wallet, chain and session expiry.</p>
      <h3 id="compute-example-title">Your first encrypted sum</h3><p>To test an encrypted sum, enter 24 and 18 in the Engine, choose addition and execute. Decrypt the result in the same browser tab to read 42. For local calculation, payment and auction simulations, see <Link href="/docs/research#educational-workspaces">Educational workspaces</Link>.</p>
    </> },
  ],
};
