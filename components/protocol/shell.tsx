"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, short } from "@/components/dashboard/ui";
import { ZenoLogo } from "@/app/zeno-logo";
import { GitHubLink } from "@/app/github-link";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import type { ConsoleOverview } from "@/lib/protocol/overview";

const links = [
  { label: "Overview", path: "/dashboard", icon: "overview" },
  { label: "Gateway", path: "/dashboard/gateway", icon: "network" },
  { label: "Engine", path: "/dashboard/engine", icon: "engine" },
  { label: "Contracts", path: "/dashboard/contracts", icon: "receipts" },
  { label: "SDK", path: "/dashboard/sdk", icon: "compute" },
];
const assetLinks = [
  { label: "Assets", path: "/app", icon: "assets" },
  { label: "USDG vault", path: "/app/usdg", icon: "wallet" },
  { label: "Activity", path: "/app/activity", icon: "receipts" },
  { label: "Settings", path: "/app/settings", icon: "settings" },
];
function inAssets(path: string) {
  return path === "/app/assets" || assetLinks.some(entry => entry.path === path);
}

const ConsoleContext = createContext<{
  networks: ProtocolNetwork[];
  overview: ConsoleOverview | null;
  error: string;
  refresh: () => void;
} | null>(null);

export function useConsole() {
  const context = useContext(ConsoleContext);
  if (!context) throw new Error("Console provider missing");
  return context;
}

function Navigation({ close }: { close?: () => void }) {
  const pathname = usePathname();
  const app = inAssets(pathname);
  const wallet = useProtocolWallet();
  const link = (entry: typeof links[number]) => (
    <Link key={entry.path} href={entry.path} className="pc-nav-link" title={entry.label}
      aria-label={entry.label} aria-current={entry.path === pathname || (pathname === "/app/assets" && entry.path === "/app") ? "page" : undefined} onClick={close}>
      <Icon name={entry.icon} /><span>{entry.label}</span>
    </Link>
  );
  return <>
    <Link href="/" className="pc-brand" aria-label="ZENO home"><ZenoLogo /><i aria-hidden="true" /></Link>
    <nav aria-label="Workspace navigation" className="pc-groups">
      {app ? <div><p>ZENO App</p>{assetLinks.map(link)}</div> : <>
        <div><p>Workspace</p>{link(links[0])}</div>
        <div><p>Protocol</p>{links.slice(1).map(link)}</div>
      </>}
      <div><p>Switch workspace</p>{link(app ? { label: "ZENO Console", path: "/dashboard", icon: "compute" } : { label: "ZENO App", path: "/app", icon: "assets" })}</div>
      <div><p>Resources</p>{link({ label: "Documentation", path: "/docs", icon: "docs" })}<GitHubLink className="pc-nav-link" /></div>
    </nav>
    <div className="pc-side-bottom">
      {!app && link({ label: "Settings", path: "/dashboard/settings", icon: "settings" })}
      <button className="pc-nav-link" title="Disconnect Wallet" aria-label="Disconnect Wallet" onClick={() => {close?.(); void wallet.disconnect();}}>
        <Icon name="wallet" /><span>Disconnect Wallet</span>
      </button>
    </div>
  </>;
}

function ReconnectNotice({ reconnect }: { reconnect: () => void }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return <div className="pc-reconnect">
    <p role="status">Your session is active. Reconnect your wallet to sign transactions.</p>
    <button className="pc-button" type="button" onClick={reconnect}>Reconnect wallet</button>
  </div>;
}

export function ProtocolShell({ networks, children }: { networks: ProtocolNetwork[]; children: ReactNode }) {
  const wallet = useProtocolWallet();
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const account = useRef<HTMLDetailsElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [overview, setOverview] = useState<ConsoleOverview | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const app = inAssets(pathname);
  const localNetworks = networks.filter(n => n.local);
  const localActive = localNetworks.some(n => n.id === wallet.session.chainId);
  const switchDisabled = wallet.busy || !wallet.provider;
  const title = app ? assetLinks.find(item => item.path === pathname)?.label ?? "Assets" : links.find(item => item.path === pathname)?.label ?? (pathname.startsWith("/app/") ? "Local tools" : "Settings");

  useEffect(() => {
    if (app && pathname !== "/app/settings") return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/protocol/overview", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 ? "Wallet session expired." : "Workspace status is unavailable.");
        const data: ConsoleOverview = await response.json();
        setOverview(data); setError("");
      } catch (err) {
        if (!controller.signal.aborted) {
          setOverview(null);
          setError(err instanceof Error ? err.message : "Could not read workspace status.");
        }
      }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [wallet.session.address, wallet.session.chainId, pathname, revision, app]);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!account.current?.contains(event.target as Node)) account.current?.removeAttribute("open");
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && account.current?.open) {
        account.current.open = false; account.current.querySelector("summary")?.focus();
      }
    }
    const wide = window.matchMedia("(min-width: 901px)");
    const closeWide = () => { if (wide.matches) drawer.current?.close(); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    wide.addEventListener("change", closeWide);
    return () => {
      document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape);
      wide.removeEventListener("change", closeWide);
    };
  }, []);

  return <ConsoleContext.Provider value={{ networks, overview, error, refresh }}>
    <div className="pc-shell" data-collapsed={collapsed}>
      <a className="skip-link" href="#console-main">Skip to workspace</a>
      <aside className="pc-sidebar"><Navigation /></aside>
      <dialog ref={drawer} className="pc-drawer" onClick={event => { if (event.target === drawer.current) drawer.current?.close(); }} aria-label="Workspace menu">
        <div className="pc-drawer-inner">
          <button type="button" className="pc-drawer-close pc-icon-button" aria-label="Close navigation" onClick={() => drawer.current?.close()}><Icon name="close" /></button>
          <Navigation close={() => drawer.current?.close()} />
        </div>
      </dialog>
      <div className="pc-workspace">
        <header className="pc-topbar">
          <button className="pc-icon-button pc-desktop-toggle" type="button" aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed(!collapsed)}><Icon name="menu" /></button>
          <button className="pc-icon-button pc-mobile-toggle" type="button" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Icon name="menu" /></button>
          <div className="pc-breadcrumb"><Link href={app ? "/app" : "/dashboard"}>{app ? "ZENO App" : "ZENO Console"}</Link><span>/</span><strong>{title}</strong></div>
          <div className="pc-account-tools">
            {!app && <span className="pc-connection" data-ready={overview?.gateway.available || false}>{overview ? (overview.gateway.available ? "Gateway ready" : "Gateway offline") : (error ? "Status unavailable" : "Checking services")}</span>}
            {localActive ? <label className="pc-network-select"><Icon name="network" /><select aria-label="Active network" value={wallet.session.chainId} disabled={switchDisabled}
              onChange={event => void wallet.switchNetwork(Number(event.target.value))}>
              {networks.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select></label> : <div className="pc-network-switch" role="group" aria-label="Robinhood wallet network">
              {networks.filter(n => !n.local).map(n => <button key={n.id} type="button"
                aria-pressed={wallet.session.chainId === n.id} disabled={switchDisabled}
                onClick={() => void wallet.switchNetwork(n.id)}>{n.testnet ? "Testnet" : "Mainnet"}</button>)}
            </div>}
            <details ref={account} className="pc-account">
              <summary aria-label="Wallet account"><Icon name="wallet" /> <span>{short(wallet.session.address)}</span></summary>
              <div><code>{wallet.session.address}</code><Link href={app ? "/app/settings" : "/dashboard/settings"} onClick={() => account.current?.removeAttribute("open")}>Settings</Link>
                {!localActive && localNetworks.map(n => <button key={n.id} type="button" disabled={switchDisabled}
                  onClick={() => { account.current?.removeAttribute("open"); void wallet.switchNetwork(n.id); }}>Switch to {n.name.toLowerCase()}</button>)}
                <button onClick={() => void wallet.disconnect()}>Disconnect Wallet</button></div>
            </details>
          </div>
        </header>
        {!wallet.provider && !wallet.busy && <ReconnectNotice reconnect={wallet.reconnect} />}
        {wallet.error && <p className="pc-notice" role="alert">{wallet.error}</p>}
        <main id="console-main" className="pc-main">{children}</main>
      </div>
    </div>
  </ConsoleContext.Provider>;
}
