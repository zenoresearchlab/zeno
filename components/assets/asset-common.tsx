"use client";

import { formatEther, formatUnits } from "viem";
import { useConsole } from "@/components/protocol/shell";
import { shortHex } from "@zenoresearchlab/sdk/gateway/client";
import { networks } from "@/lib/dashboard/network";
import type { AssetKind } from "@zenoresearchlab/sdk/assets/types";
import styles from "./assets.module.css";

export const operationNames: Record<AssetKind, string> = {
  shield: "Shield",
  send: "Send",
  bridge: "Bridge",
  unshield: "Unshield",
};
export const privacyNotes: Record<AssetKind, string> = {
  shield: "The ERC-20 approval, deposit amount and wallet address are public on the canonical chain.",
  send: "Your browser seals the amount. Wallet addresses, transaction time and the encrypted state reference are public.",
  bridge:
    "Your browser seals the amount. Both chains, the participating wallets and the message ID are public. The operator verifies the source debit before relay.",
  unshield:
    "The withdrawal amount and recipient wallet address become public when the canonical vault releases mock USDC.",
};
export function networkName(id: number) {
  if (id === 31337) return "Local source";
  if (id === 31338) return "Local destination";
  if (id === networks.mainnet.id) return "Robinhood Chain Mainnet";
  return Object.values(networks).find((item) => item.id === id)?.name ?? `Chain ${id}`;
}
export function publicGasNotice(chain: number) {
  if (chain === networks.mainnet.id)
    return "This operation uses mock USDC. Review the live fee in your wallet. You pay gas in real ETH on Robinhood Chain Mainnet.";
  if (chain === networks.testnet.id)
    return "Your wallet pays the network fee in test ETH on Robinhood Testnet.";
  return null;
}
export const displayUnits = (value: string) => formatUnits(BigInt(value), 6);
export const displayFee = (wei: string) => `${formatEther(BigInt(wei))} ETH`;
export function TransactionRef({ value, chain }: { value: string; chain: number }) {
  const { networks } = useConsole();
  const explorer = networks.find((n) => n.id === chain)?.explorer;
  return explorer ? (
    <a className={styles.hashLink} href={explorer + "/tx/" + value} target="_blank" rel="noreferrer">
      {shortHex(value)} ↗
    </a>
  ) : (
    <code className={styles.hash}>{value}</code>
  );
}
