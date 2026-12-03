"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useConnectWallet, usePrivy, useWallets, type BaseConnectedEthereumWallet } from "@privy-io/react-auth";
import type { WalletSession } from "@/lib/auth/session";
import { probeSessionWallet, sessionSigner } from "@/lib/auth/wallet-binding";
import type { EthereumProvider } from "@/lib/dashboard/network";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import {
  broadcastSessionChange, changeKey, readPreference, rememberWallet,
  revokeWorkspaceSession, signWorkspaceWallet, WalletContext, walletError,
} from "./wallet-access";

type Wallet = BaseConnectedEthereumWallet;
type Connection = { wallet: Wallet; provider: EthereumProvider };

export function AuthenticatedWallet({ session, networks, children }: {
  session: WalletSession; networks: ProtocolNetwork[]; children: ReactNode;
}) {
  const { ready: privyReady } = usePrivy();
  const { wallets, ready } = useWallets();
  const [chosen, setChosen] = useState<Wallet | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [networkChange, setNetworkChange] = useState<{ wallet: Wallet; network: ProtocolNetwork } | null>(null);
  const [switchStatus, setSwitchStatus] = useState("");
  // While the user is signing for the new network, suspend the old signer and its mismatch listener.
  const transition = useRef<"idle" | "signing" | "retry">("idle");
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const ending = useRef(false);
  const invalid = useRef(false);

  const preference = readPreference();
  const matching = wallets.filter(item => item.address.toLowerCase() === session.address.toLowerCase());
  // Another connector may expose the same account on a different chain.
  const wallet = preference
    ? matching.find(item => item.meta.id === preference) ?? wallets.find(item => item.meta.id === preference) ?? chosen
    : chosen ?? matching[0];

  const endSession = useCallback(async (release?: Wallet | null) => {
    if (ending.current) return;
    ending.current = true;
    invalid.current = true;
    setLocked(true);
    window.dispatchEvent(new Event("zeno:wallet-cleared"));
    setError("");
    try {
      await revokeWorkspaceSession(session);
      broadcastSessionChange();
      try { release?.disconnect(); } finally { window.location.reload(); }
    } catch {
      setError("Your workspace is locked. Reconnect to the network to finish signing out.");
    } finally { ending.current = false; }
  }, [session]);

  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet: selected }) => {
      if (selected.type !== "ethereum") { setError("Choose an EVM wallet."); return; }
      if (selected.address.toLowerCase() !== session.address.toLowerCase()) { void endSession(); return; }
      rememberWallet(selected);
      setChosen(selected);
      setError("");
      setAttempt(n => n + 1);
    },
    onError: () => setError("Wallet connection was interrupted. You can reconnect to sign transactions."),
  });

  // A server session survives provider discovery, a locked extension and temporary RPC failures.
  // Listen to session expiry and revocation even while Privy has no connected wallet.
  useEffect(() => {
    let alive = true;
    function reload() {
      if (!alive || invalid.current || transition.current !== "idle") return;
      invalid.current = true;
      setLocked(true);
      window.dispatchEvent(new Event("zeno:wallet-cleared"));
      window.location.reload();
    }
    async function check() {
      if (!alive || invalid.current || document.hidden) return;
      try {
        const response = await fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" });
        if (response.status === 401) { reload(); return; }
        if (response.ok) {
          const { session: current } = await response.json();
          if (!current || current.address !== session.address || current.chainId !== session.chainId || current.expiresAt !== session.expiresAt) reload();
        }
      } catch { /* A later focus or poll can retry. The backend checks every request. */ }
    }
    function storage(event: StorageEvent) { if (event.key === changeKey) void check(); }
    const expiry = window.setTimeout(() => {
      if (transition.current === "idle") void endSession();
    }, Math.max(0, session.expiresAt - Date.now()));
    const poll = window.setInterval(() => void check(), 60_000);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", check);
    return () => {
      alive = false;
      clearTimeout(expiry); clearInterval(poll);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", check);
    };
  }, [session, endSession]);

  useEffect(() => {
    if (!ready || !wallet) return;
    const selected = wallet;
    let alive = true;
    let checking = false;
    let provider: EthereumProvider | undefined;
    let signer: EthereumProvider | undefined;
    let generation = 0;
    let timer: number | undefined;
    let delay = 700;

    function retry() {
      if (!alive || invalid.current) return;
      clearTimeout(timer);
      timer = window.setTimeout(check, delay);
      delay = Math.min(delay * 2, 10_000);
    }
    function unavailable() {
      if (!alive || invalid.current) return;
      generation++;
      signer = undefined;
      setConnection(null);
      retry();
    }
    function walletDisconnected() {
      if (signer) window.dispatchEvent(new Event("zeno:wallet-cleared"));
      detachProvider();
      unavailable();
    }
    function detachProvider() {
      provider?.removeListener?.("accountsChanged", accountChanged);
      provider?.removeListener?.("chainChanged", chainChanged);
      provider?.removeListener?.("disconnect", walletDisconnected);
      provider = undefined;
    }
    function accountChanged(accounts: unknown) {
      if (transition.current !== "idle") return;
      const address = Array.isArray(accounts) ? accounts[0] : undefined;
      if (!address) { walletDisconnected(); return; }
      if (typeof address === "string" && /^0x[\da-f]{40}$/i.test(address) && address.toLowerCase() !== session.address.toLowerCase()) {
        void endSession();
      } else {
        unavailable();
        void check();
      }
    }
    function chainChanged(chain: unknown) {
      if (transition.current !== "idle") return;
      if (typeof chain === "string" && /^0x[\da-f]+$/i.test(chain) && BigInt(chain) !== BigInt(session.chainId)) {
        void endSession();
      } else {
        unavailable();
        void check();
      }
    }
    async function check() {
      if (!alive || invalid.current || transition.current !== "idle" || checking || document.hidden) return;
      const version = generation;
      checking = true;
      try {
        if (!provider) {
          const candidate = await selected.getEthereumProvider();
          if (!alive || invalid.current) return;
          provider = candidate;
          provider.on?.("accountsChanged", accountChanged);
          provider.on?.("chainChanged", chainChanged);
          provider.on?.("disconnect", walletDisconnected);
        }
        const state = await probeSessionWallet(provider, session);
        if (!alive || invalid.current || transition.current !== "idle" || version !== generation) return;
        if (state === "changed") { void endSession(); return; }
        if (state === "unavailable") { unavailable(); return; }
        clearTimeout(timer);
        delay = 700;
        if (!signer) {
          signer = sessionSigner(provider, session, () => alive && !invalid.current && transition.current === "idle" && version === generation, () => void endSession());
          setConnection({ wallet: selected, provider: signer });
        }
      } catch { unavailable(); }
      finally { checking = false; }
    }
    void check();
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    const poll = window.setInterval(check, 60_000);
    return () => {
      alive = false;
      clearTimeout(timer); clearInterval(poll);
      detachProvider();
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [ready, wallet, session, endSession, attempt]);

  const provider = ready && wallet && connection?.wallet === wallet ? connection.provider : null;
  async function authorizeNetwork(selected: Wallet, network: ProtocolNetwork) {
    if (transition.current === "signing" || invalid.current) return;
    const oldSessionActive = transition.current === "idle";
    transition.current = "signing";
    setNetworkChange({ wallet: selected, network });
    setSwitchStatus("Checking wallet…");
    setError("");
    window.dispatchEvent(new Event("zeno:wallet-cleared"));
    try {
      await signWorkspaceWallet(selected, networks, network.id, setSwitchStatus, session.address);
      // Verification rotates the HTTP-only session. Reload the same route using its new chain.
      window.location.reload();
    } catch (cause) {
      const previous = await selected.getEthereumProvider().then(p => probeSessionWallet(p, session), () => "unavailable");
      setError(walletError(cause));
      if (oldSessionActive && previous === "matched" && session.expiresAt > Date.now()) {
        transition.current = "idle";
        setNetworkChange(null);
        setAttempt(n => n + 1);
      } else {
        setSwitchStatus("Closing the previous session…");
        try {
          await revokeWorkspaceSession(session);
          broadcastSessionChange();
        } catch {
          setError("Reconnect to the network to finish signing in or disconnect your wallet.");
        }
        transition.current = "retry";
      }
      setSwitchStatus("");
    }
  }
  async function switchNetwork(chainId: number) {
    const target = networks.find(n => n.id === chainId);
    if (provider && wallet && target && transition.current === "idle" && chainId !== session.chainId)
      await authorizeNetwork(wallet, target);
  }

  if (locked) return <main className="pc-loading" role="status"><div>
    <p>{error || "Closing your wallet session…"}</p>
    {error && <button className="pc-button" onClick={() => void endSession(wallet)}>Retry sign out</button>}
  </div></main>;

  if (networkChange) return <main className="pc-loading"><div className="pc-network-transition">
    <h1>{networkChange.network.name}</h1>
    {switchStatus ? <p role="status">{switchStatus}</p> : <>
      <p role="alert">{error}</p>
      <button className="pc-button pc-primary" type="button" onClick={() => void authorizeNetwork(networkChange.wallet, networkChange.network)}>Retry sign-in</button>
      <button className="pc-button" type="button" onClick={() => void endSession(networkChange.wallet)}>Disconnect wallet</button>
    </>}
  </div></main>;

  return <WalletContext.Provider value={{
    session, provider, busy: !ready || !privyReady, error, switchNetwork,
    reconnect: () => { setError(""); connectWallet({ walletChainType: "ethereum-only", description: "Reconnect the wallet for this workspace." }); },
    disconnect: () => endSession(wallet),
  }}>{children}</WalletContext.Provider>;
}
