import { maxAssetUnits, type AssetAdmissionPolicy, type AssetKind } from "./types";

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

// Scope is admission of new risk. The relay can finish a confirmed debit or
// an escrowed deposit and the owner can still recover an unsettled deposit.
export function checkAssetAdmission(
  policy: AssetAdmissionPolicy,
  kind: AssetKind,
  canonical: boolean,
  sameRecipient: boolean,
  publicUnits: bigint,
) {
  if (kind === "unshield" || (kind === "bridge" && !canonical && sameRecipient)) return;
  if (policy.mode === "exit-only")
    throw new Error("New deposits and transfers are paused. You can bridge back to your own wallet and unshield.");
  if (kind === "shield" && publicUnits > BigInt(policy.maxShieldUnits))
    throw new Error("This deposit exceeds the configured Shield limit.");
}
