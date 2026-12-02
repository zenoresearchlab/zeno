import type { AssetChain } from "./types";

export function selectedAssetNetwork() {
  const name = process.env.ZENO_ASSET_NETWORK || "local";
  if (name !== "local" && name !== "robinhood-mainnet" && name !== "robinhood-testnet")
    throw new Error("Unrecognized asset network configuration.");
  return name;
}

export function selectedPublicAssetChain(): 4663 | 46630 | null {
  const name = selectedAssetNetwork();
  return name === "local" ? null : name === "robinhood-mainnet" ? 4663 : 46630;
}

export function matchesAssetNetwork(chain: number): chain is AssetChain {
  const selected = selectedPublicAssetChain();
  return selected === null ? chain === 31337 || chain === 31338 : chain === selected;
}
