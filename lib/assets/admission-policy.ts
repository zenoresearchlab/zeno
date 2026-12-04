import { maxAssetUnits, type AssetAdmissionPolicy } from "./types";

// Only these two public policy fields are sent to the browser.
export function readAssetAdmissionPolicy(): AssetAdmissionPolicy {
  const mode = process.env.ZENO_ASSET_ADMISSION_MODE ?? "open";
  const cap = process.env.ZENO_ASSET_MAX_SHIELD_UNITS ?? String(maxAssetUnits);
  const validCap = /^(0|[1-9][0-9]{0,10})$/.test(cap) && BigInt(cap) <= maxAssetUnits;
  return {
    mode: mode === "open" ? "open" : "exit-only",
    maxShieldUnits: validCap ? cap : "0",
  };
}

export { checkAssetAdmission } from "@zenoresearchlab/sdk/assets/admission-policy";
