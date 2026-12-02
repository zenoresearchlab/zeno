import { maxAssetUnits } from "./types";

export type AssetPublicContext = { id: string; ingressKey: JsonWebKey };

// Six decimals. Twice this limit fits in the signed 38-bit BFV plaintext
// modulus, so deciding a computed delta cannot mistake wraparound for funds.
export const MAX_ASSET_UNITS = maxAssetUnits;

/** Seals an integer to the admission service, bound to the wallet's exact request. */
export async function encryptAssetUnits(
  context: AssetPublicContext,
  units: bigint,
  binding: string,
): Promise<string> {
  if (typeof units !== "bigint" || units <= BigInt(0) || units > MAX_ASSET_UNITS)
    throw new Error("Enter a positive amount within the mock asset limit.");
  if (!/^0x[\da-f]{64}$/.test(binding)) throw new Error("Invalid asset request binding.");
  const key = await crypto.subtle.importKey(
    "jwk",
    context.ingressKey,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  const text = new TextEncoder();
  const sealed = await crypto.subtle.encrypt(
    { name: "RSA-OAEP", label: text.encode(context.id + ":" + binding) },
    key,
    text.encode(units.toString()),
  );
  return btoa(String.fromCharCode(...new Uint8Array(sealed)));
}
