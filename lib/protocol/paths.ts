import { resolve } from "node:path";
import { selectedAssetNetwork } from "../assets/network-mode";

// Keep the original local storage location. Each public network gets an
// independent wallet session database, asset ledger and key directory.
export function protocolDirectory() {
  const profile = selectedAssetNetwork();
  return profile === "local" ? resolve(".zeno") : resolve(".zeno", profile);
}

export function ledgerPath() {
  return process.env.ZENO_DB_PATH || resolve(protocolDirectory(), "protocol.sqlite");
}
