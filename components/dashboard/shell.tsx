"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ZenoLogo } from "@/app/zeno-logo";
import { modules } from "@/lib/dashboard/model";
import { networks, type NetworkKey } from "@/lib/dashboard/network";
import { useWorkspace } from "./provider";
import { Badge, Icon, short, dateTime } from "./ui";
import styles from "./shell.module.css";

const navGroups = [
  { label: "Workspace", items: modules.filter(item => item.group === "Workspace") },
  { label: "Applications", items: modules.filter(item => item.group === "Confidential Finance" || item.group === "Intelligence") },
  { label: "Developer", items: modules.filter(item => item.group === "Developer") },
  { label: "Settings", items: modules.filter(item => item.group === "Settings") },
];

function NetworkControl({ network, onChange, inDrawer = false }: {
  network: NetworkKey;
  onChange: (key: NetworkKey) => void;
  inDrawer?: boolean;
}) {
  return (
    <label className={`${styles.network} ${inDrawer ? styles.drawerNetwork : styles.headerNetwork}`}>
      <Icon name="network" />
      <span className="d-sr-only">Workspace network</span>
      <select value={network} onChange={event => onChange(event.target.value as NetworkKey)}>
        <option value="testnet">{networks.testnet.name}</option>
        <option value="mainnet">{networks.mainnet.name}</option>
      </select>
    </label>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const state = useWorkspace();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLDialogElement>(null);
  const notifications = useRef<HTMLDialogElement>(null);
  const wallet = useRef<HTMLDialogElement>(null);
  const active = modules.find(module => `/app${module.path ? `/${module.path}` : ""}` === pathname) ?? modules[0];
  const results = modules.filter(module => `${module.label} ${module.group}`.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open]") && !search.current?.open) return;
      event.preventDefault();
      if (!search.current?.open) {
        setQuery("");
        search.current?.showModal();
      }
    };
    const desktop = window.matchMedia("(min-width: 1025px)");
    const closeDesktopDrawer = () => { if (desktop.matches) drawer.current?.close(); };
    desktop.addEventListener("change", closeDesktopDrawer);
    window.addEventListener("keydown", onKey);
    return () => {
      desktop.removeEventListener("change", closeDesktopDrawer);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  function openSearch() {
    setQuery("");
    search.current?.showModal();
  }

  function sidebar(mobile = false) {
    return (
      <>
        <div className={styles.brandRow}>
          <Link href="/" aria-label="ZENO home" className={styles.brand}>
            <Image src="/icon.svg" width={30} height={30} alt="" unoptimized />
            <span className={styles.wordmark}><ZenoLogo /></span>
          </Link>
          {mobile && <button type="button" className={styles.tool} aria-label="Close navigation" onClick={() => drawer.current?.close()}><Icon name="close" /></button>}
        </div>
        <nav className={styles.nav} id={mobile ? "mobile-workspace-navigation" : "workspace-navigation"} aria-label={mobile ? "Mobile workspace navigation" : "Workspace navigation"}>
          {navGroups.map(group => (
            <div className={styles.group} key={group.label}>
              <p className={styles.groupName}>{group.label}</p>
              {group.items.map(item => (
                <Link
                  key={item.path}
                  className={styles.navLink}
                  aria-current={active.path === item.path ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  href={item.path ? `/app/${item.path}` : "/app"}
                  onClick={() => drawer.current?.close()}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className={styles.sidebarFoot}>
          {mobile && <NetworkControl network={state.network} onChange={state.setNetwork} inDrawer />}
          <Link href="/app/documentation" className={styles.scope} title="Local simulation · View workspace scope" aria-label="Local simulation · View workspace scope" onClick={() => drawer.current?.close()}>
            <span className={styles.scopeIcon}><Icon name="playground" /></span>
            <span className={styles.scopeText}><strong>Local simulation</strong><small>View workspace scope</small></span>
            <Icon name="chevron" />
          </Link>
        </div>
      </>
    );
  }

  return <div className={`dashboard ${styles.frame}`} data-theme={state.theme} data-collapsed={collapsed}>
    <a className="skip-link" href="#workspace-main">Skip to workspace</a>
    <aside className={styles.sidebar}>{sidebar()}</aside>
    <div className="d-main-shell">
      <header className={styles.topbar}>
        <div className={styles.path}>
          <button
            type="button"
            className={`${styles.tool} ${styles.collapse}`}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="workspace-navigation"
            onClick={() => setCollapsed(!collapsed)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" />
            </svg>
          </button>
          <button type="button" className={`${styles.tool} ${styles.mobileMenu}`} aria-label="Open navigation" aria-haspopup="dialog" aria-controls="workspace-drawer" onClick={() => drawer.current?.showModal()}><Icon name="menu" /></button>
          <span className={styles.pathRoot}>Workspace</span>
          <span className={styles.pathDivider} aria-hidden="true">/</span>
          <strong>{active.label}</strong>
        </div>
        <div className={styles.tools}>
          <button type="button" className={styles.search} aria-label="Search workspace" aria-haspopup="dialog" title="Search workspace (Ctrl or ⌘ K)" onClick={openSearch}>
            <Icon name="search" /><span>Search</span><kbd>⌘ K</kbd>
          </button>
          <NetworkControl network={state.network} onChange={state.setNetwork} />
          <button type="button" className={styles.tool} aria-label="Open notifications" aria-haspopup="dialog" title="Notifications" onClick={() => notifications.current?.showModal()}>
            <Icon name="bell" />{state.data.jobs.some(job => job.status === "Completed") && <span className={styles.unread} />}
          </button>
          <button type="button" className={styles.tool} title={state.theme === "light" ? "Use dark theme" : "Use light theme"} aria-label={state.theme === "light" ? "Use dark theme" : "Use light theme"} onClick={() => state.setTheme(state.theme === "light" ? "dark" : "light")}>
            <Icon name={state.theme === "light" ? "moon" : "sun"} />
          </button>
          <button type="button" className={styles.wallet} aria-label={state.address ? `Manage wallet ${state.address}` : "Connect wallet"} aria-haspopup="dialog" title={state.address ? "Manage wallet" : "Connect wallet"} onClick={() => wallet.current?.showModal()}>
            <Icon name="wallet" /><span>{state.address ? short(state.address) : "Connect wallet"}</span>
          </button>
        </div>
      </header>
      <main id="workspace-main" className="d-content">{children}</main>
      <footer className="d-footer"><span>ZENO workspace</span><Link href="/">Back to website</Link></footer>
    </div>
    <dialog
      id="workspace-drawer"
      ref={drawer}
      className={styles.drawer}
      aria-label="Workspace navigation"
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) drawer.current?.close();
      }}
    >
      {sidebar(true)}
    </dialog>
    <dialog ref={search} className="d-dialog" aria-labelledby="search-title"><div className="d-dialog-header"><h2 id="search-title">Search your workspace</h2><button type="button" className="d-icon-button" aria-label="Close search" onClick={() => search.current?.close()}><Icon name="close" /></button></div><input autoFocus aria-label="Search modules and policies" placeholder="Search modules or saved policies…" value={query} onChange={event => setQuery(event.target.value)} /><div className="d-search-results">{results.map(module => <Link key={module.path} href={`/app${module.path ? `/${module.path}` : ""}`} onClick={() => search.current?.close()}><Icon name={module.icon} /><span>{module.label}<small>{module.group}</small></span>{module.status && <Badge>{module.status}</Badge>}</Link>)}{query && state.data.policies.filter(policy => policy.name.toLowerCase().includes(query.toLowerCase())).map(policy => <Link key={policy.id} href={`/app/engine#policy-${policy.id}`} onClick={() => search.current?.close()}><Icon name="engine" />{policy.name}<Badge>Policy</Badge></Link>)}{results.length === 0 && !state.data.policies.some(policy => policy.name.toLowerCase().includes(query.toLowerCase())) && <p>No matching workspace items.</p>}</div></dialog>
    <dialog ref={notifications} className="d-dialog" aria-labelledby="notifications-title"><div className="d-dialog-header"><h2 id="notifications-title">Notifications</h2><button type="button" className="d-icon-button" aria-label="Close notifications" onClick={() => notifications.current?.close()}><Icon name="close" /></button></div>{state.data.jobs.length === 0 ? <p className="d-muted">No execution notifications yet. Run a simulation to see its status here.</p> : <div className="d-notification-list">{state.data.jobs.slice(0, 15).map(job => <Link href="/app/compute" key={job.id} onClick={() => notifications.current?.close()}><Badge tone={job.status === "Completed" ? "green" : "neutral"}>{job.status}</Badge><div><strong>{job.backend} simulation</strong><small>{short(job.id)} · {dateTime(job.createdAt)} WITA</small></div></Link>)}</div>}</dialog>
    <dialog ref={wallet} className="d-dialog" aria-labelledby="wallet-title"><div className="d-dialog-header"><h2 id="wallet-title">{state.address ? "Connected wallet" : "Connect a wallet"}</h2><button type="button" className="d-icon-button" aria-label="Close wallet menu" onClick={() => wallet.current?.close()}><Icon name="close" /></button></div>{state.address ? <><p className="d-mono d-break">{state.address}</p><dl className="d-details-list"><div><dt>Wallet chain ID</dt><dd>{state.walletChain ?? "Unchecked"}</dd></div><div><dt>Selected workspace</dt><dd>{networks[state.network].name}</dd></div><div><dt>Network match</dt><dd>{state.walletChain === networks[state.network].id ? "Verified chain ID" : "Different network"}</dd></div></dl><div className="d-actions"><button className="d-button" type="button" disabled={state.walletBusy} onClick={state.switchWallet}>Switch wallet to selected network</button><button className="d-button" type="button" onClick={() => { state.disconnect(); wallet.current?.close(); }}>Disconnect workspace</button></div><p className="d-help">Connecting supplies an address. It does not authenticate ownership or authorize any financial operation.</p></> : <><p className="d-muted">Select an installed EVM wallet. No signature, transaction, or payment is requested.</p><div className="d-wallet-options">{state.wallets.map(option => <button type="button" className="d-button" key={option.id} disabled={state.walletBusy} onClick={() => state.connect(option.id)}><Icon name="wallet" />{option.name}</button>)}{state.wallets.length === 0 && <p className="d-help">No compatible browser wallet detected. You can use the local workspace without one.</p>}</div></>}</dialog>
    {state.toast && <div className="d-toast" role="status">{state.toast}<button type="button" aria-label="Dismiss notification" onClick={() => state.notify("")}><Icon name="close" /></button></div>}
  </div>;
}
