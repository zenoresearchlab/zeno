"use client";

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  PrivyProvider, useConnectWallet, usePrivy,
  type BaseConnectedEthereumWallet, type PrivyClientConfig,
} from "@privy-io/react-auth";
import type { WalletSession } from "@/lib/auth/session";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import { Icon } from "@/components/dashboard/ui";
import { signWorkspaceWallet, walletError } from "./wallet-access";
import { EntryFrame } from "./entry-frame";
import { AuthenticatedWallet } from "./privy-session";
import styles from "./wallet-access.module.css";

const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() || "cmx5360qu011h0hkxsw3x16sl";

function WalletEntry({ networks }: { networks: ProtocolNetwork[] }) {
  const router = useRouter();
  const { ready } = usePrivy();
  const [opening, startTransition] = useTransition();
  const [chosen, setChosen] = useState<BaseConnectedEthereumWallet | null>(null);
  const [network, setNetwork] = useState(networks[0].id);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const signing = useRef(false);

  async function sign(wallet: BaseConnectedEthereumWallet) {
    if (signing.current) return;
    signing.current = true;
    setError("");
    setStatus("Checking wallet…");
    try {
      await signWorkspaceWallet(wallet, networks, network, setStatus);
      setStatus("Opening workspace…");
      startTransition(() => router.refresh());
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      signing.current = false;
      setStatus("");
    }
  }

  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (wallet.type !== "ethereum") { setError("Select an Ethereum-compatible wallet."); return; }
      setChosen(wallet);
      void sign(wallet);
    },
    onError: () => setError("Wallet connection was interrupted. You can try again."),
  });

  function chooseWallet() {
    setError("");
    connectWallet({ walletChainType: "ethereum-only", description: "Choose a wallet for your ZENO workspace." });
  }

  const selectedNetwork = networks.find(item => item.id === network) ?? networks[0];
  const busy = !!status || opening;
  return (
    <EntryFrame network={selectedNetwork}>
      <div className={styles.actions}>
        <label className={styles.networkField}>
          Network
          <span className={styles.selectWrap}>
            <Icon name="network" className={styles.networkIcon} />
            <select value={network} disabled={busy} onChange={event => setNetwork(Number(event.target.value))}>
              {networks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <Icon name="chevron" className={styles.chevron} />
          </span>
        </label>
        {chosen && (
          <div className={styles.selectedWallet}>
            <span>{chosen.meta.name} · {chosen.address.slice(0, 6)}…{chosen.address.slice(-4)}</span>
            <button type="button" disabled={busy} onClick={chooseWallet}>Choose another wallet</button>
          </div>
        )}
        <button type="button" className={styles.primary} disabled={busy || !ready} aria-busy={busy}
          onClick={() => chosen ? void sign(chosen) : chooseWallet()}>
          <Icon name="wallet" />
          {status || (opening ? "Opening workspace…" : "") || (chosen ? "Sign in with wallet" : "Connect Wallet")}
        </button>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <p className={styles.note}><Icon name="security" /> Sign in with Privy using a gas-free signature.</p>
        <span className={styles.srOnly} role="status">{status}</span>
      </div>
    </EntryFrame>
  );
}

type WorkspaceProps = { session: WalletSession | null; networks: ProtocolNetwork[]; children: ReactNode };

export default function PrivyWorkspace(props: WorkspaceProps) {
  const config = useMemo<PrivyClientConfig>(() => {
    const chains = props.networks.map(network => ({
      id: network.id, name: network.name, nativeCurrency: network.nativeCurrency,
      rpcUrls: { default: { http: [network.rpc] } }, testnet: network.testnet,
      ...(network.explorer ? { blockExplorers: { default: { name: network.name + " Explorer", url: network.explorer } } } : {}),
    }));
    return {
      appearance: { theme: "#f8f8f3", accentColor: "#ffdf39", logo: "/icon.svg", walletChainType: "ethereum-only" },
      supportedChains: chains, defaultChain: chains[0], loginMethods: ["wallet"],
    };
  }, [props.networks]);

  return <PrivyProvider appId={appId} config={config}>{props.session
    ? <AuthenticatedWallet key={props.session.address + ":" + props.session.chainId + ":" + props.session.expiresAt}
        session={props.session} networks={props.networks}>{props.children}</AuthenticatedWallet>
    : <WalletEntry networks={props.networks} />}</PrivyProvider>;
}
