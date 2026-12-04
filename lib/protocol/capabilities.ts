import type { AssetSnapshot } from "../assets/types";

export type CapabilityStatus = "Available" | "Experimental" | "Local Only" | "Testnet" | "Planned" | "Unavailable";

export function observedStatus(ready: boolean, scope: "Experimental" | "Local Only" | "Testnet" | "Available"): CapabilityStatus {
  return ready ? scope : "Unavailable";
}

export function mockAssetStatus(state: AssetSnapshot): CapabilityStatus {
  if (state.chain === 31337 || state.chain === 31338) return observedStatus(state.available, "Local Only");
  if (state.chain === 46630) return observedStatus(state.available, "Testnet");
  if (state.chain === 4663) return observedStatus(state.available, "Available");
  return "Unavailable";
}
