"use client";

import { createContext, useContext } from "react";
import { stringToHex } from "viem";
import type { BaseConnectedEthereumWallet } from "@privy-io/react-auth";
import { validAddress, type EthereumProvider } from "@/lib/dashboard/network";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import type { WalletSession } from "@/lib/auth/session";

type Wallet = BaseConnectedEthereumWallet;
const preferenceKey = "zeno.wallet.provider";
export const changeKey = "zeno.wallet.session-change";

export function readPreference() {
  try { return localStorage.getItem(preferenceKey); } catch { return null; }
}
export function rememberWallet(wallet: Wallet) {
  try { localStorage.setItem(preferenceKey, wallet.meta.id); } catch { /* Storage is optional. */ }
}
export function broadcastSessionChange() {
  try { localStorage.setItem(changeKey, crypto.randomUUID()); } catch { /* The current tab still updates. */ }
}

async function post<T>(action: string, data: object): Promise<T> {
  const response = await fetch("/api/auth/" + action, {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "The sign-in service could not complete this request.");
  return result;
}

async function identity(provider: EthereumProvider) {
  const accounts = await provider.request({ method: "eth_accounts" });
  const chain = await provider.request({ method: "eth_chainId" });
  if (!Array.isArray(accounts) || !validAddress(accounts[0])) throw new Error("Unlock the wallet and select an EVM account.");
  if (typeof chain !== "string" || !/^0x[\da-f]+$/i.test(chain)) throw new Error("The wallet returned an unknown network.");
  return { address: accounts[0], chainId: Number(BigInt(chain)) };
}

function matches(a: { address: string; chainId: number }, b: { address: string; chainId: number }) {
  return a.address.toLowerCase() === b.address.toLowerCase() && a.chainId === b.chainId;
}

export function walletError(error: unknown) {
  if (typeof error === "object" && error && "code" in error && Number(error.code) === 4001) return "Wallet request declined. You can try again when ready.";
  return error instanceof Error ? error.message : "The wallet could not complete this request.";
}

export async function signWorkspaceWallet(
  wallet: Wallet,
  networks: ProtocolNetwork[],
  switchTo: number,
  setStatus: (status: string) => void,
  expectedAddress = wallet.address,
) {
  if (!networks.some(network => network.id === switchTo)) throw new Error("Choose a supported network.");
  let provider = await wallet.getEthereumProvider();
  let account = await identity(provider);
  if (account.address.toLowerCase() !== expectedAddress.toLowerCase())
    throw new Error("The wallet account has changed. Choose it again in Privy.");
  if (account.chainId !== switchTo) {
    setStatus("Switching network…");
    await wallet.switchChain(switchTo);
    provider = await wallet.getEthereumProvider();
    account = await identity(provider);
  }
  if (account.address.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new Error("The wallet account has changed. Choose it again in Privy.");
  }
  if (switchTo !== account.chainId) throw new Error("The wallet has not switched networks.");

  const { message } = await post<{ message: string }>("challenge", account);
  setStatus("Awaiting signature…");
  const signature = await provider.request({ method: "personal_sign", params: [stringToHex(message), account.address] });
  if (!matches(account, await identity(provider))) throw new Error("The selected account or network changed. Connect again.");
  setStatus("Verifying signature…");
  const { session } = await post<{ session: WalletSession }>("verify", { signature });
  if (!await identity(provider).then(current => matches(session, current), () => false)) {
    await post("logout", { expected: session });
    throw new Error("The selected account or network changed. Connect again.");
  }
  rememberWallet(wallet);
  broadcastSessionChange();
}

export function revokeWorkspaceSession(session: WalletSession) {
  return post("logout", { expected: session });
}

type WalletContext = {
  session: WalletSession; provider: EthereumProvider | null; busy: boolean; error: string;
  reconnect(): void; disconnect(): Promise<void>; switchNetwork(chainId: number): Promise<void>;
};
export const WalletContext = createContext<WalletContext | null>(null);
export function useProtocolWallet() {
  const value = useContext(WalletContext);
  if (!value) throw new Error("An authenticated workspace is required.");
  return value;
}
