import { keccak256, stringToHex, type Hex } from "viem";

export type AssetDirection = "credit" | "debit";
export type AssetBody = {
  version: 1;
  key: string;
  kind: "amount" | "balance";
  scope: string;
  cipher: string;
  mac: string;
};

export function readAssetBody(wire: string): AssetBody {
  if (typeof wire !== "string" || wire.length > 177000) throw new Error("Invalid asset ciphertext.");
  const body = JSON.parse(wire) as AssetBody;
  if (
    !body ||
    body.version !== 1 ||
    typeof body.cipher !== "string" ||
    body.cipher.length !== 174916 ||
    typeof body.key !== "string" ||
    typeof body.scope !== "string" ||
    body.scope.length > 90 ||
    (body.kind !== "amount" && body.kind !== "balance") ||
    !/^[a-f0-9]{64}$/.test(body.mac)
  )
    throw new Error("Invalid asset ciphertext.");
  return body;
}

export function assetCipherRef(wire: string): Hex {
  return keccak256(stringToHex(wire));
}

export type AssetKmsCommand =
  | { action: "context" }
  | { action: "admit"; sealed: string; binding: string }
  | { action: "public"; units: string; binding: string }
  | {
      action: "transition";
      owner: string;
      chain: number;
      previous: string | null;
      amount: string;
      direction: AssetDirection;
      candidate: string;
    }
  | { action: "balance"; token: string; owner: string; chain: number; balance: string | null }
  | { action: "checkExit"; token: string; owner: string; chain: number; balance: string | null; units: string }
  | {
      action: "amount";
      token: string;
      owner: string;
      chain: number;
      amount: string;
      binding: string;
      request: Hex;
    };
