import { encodeAbiParameters, keccak256, parseAbiParameters } from "viem";
import type { Address, Hex, TransactionQuote } from "../gateway/types";

export const assetKinds = ["shield", "send", "bridge", "unshield"] as const;
export type AssetKind = (typeof assetKinds)[number];
export type AssetChain = 31337 | 31338 | 4663 | 46630;
export type AssetAdmissionPolicy = { mode: "open" | "exit-only"; maxShieldUnits: string };
export type AssetStatus = "awaiting wallet" | "pending" | "in transit" | "completed" | "failed" | "cancelled";
export type AssetOperation = {
  id: Hex;
  kind: AssetKind;
  chain: AssetChain;
  destination: AssetChain;
  owner: Address;
  recipient: Address;
  status: AssetStatus;
  sourceTx: Hex | null;
  settlementTx: Hex | null;
  destinationTx: Hex | null;
  createdAt: string;
  updatedAt: string;
  error: string | null;
};
export type CustodyAccounting = {
  chain: AssetChain;
  blockNumber: string;
  blockHash: Hex;
  escrowUnits: string;
  backingUnits: string;
  pendingDepositUnits: string;
  surplusUnits: string;
  shieldHeadroomUnits: string;
  maxBackingUnits: string;
};
export type AssetSnapshot = {
  available: boolean;
  reason: string;
  deployment: Hex | null;
  chain: number;
  canonicalChain?: AssetChain;
  bridgeChain?: AssetChain | null;
  operatorWallet?: Address | null;
  operatorRequests?: AssetOperation[];
  wallet: Address;
  token: Address | null;
  canonical: Address | null;
  satellite: Address | null;
  publicUnits: string | null;
  allowance: string | null;
  canClaim: boolean;
  decimals: 6;
  maxUnits: string;
  admission?: AssetAdmissionPolicy;
  custody?: CustodyAccounting;
  operations: AssetOperation[];
};
export type PreparedAsset = {
  operation: AssetOperation;
  quote: TransactionQuote | null;
  approval: TransactionQuote | null;
};
export const maxAssetUnits = BigInt("10000000000");
export function assetBinding(
  deployment: Hex,
  chain: number,
  kind: AssetKind,
  owner: Address,
  recipient: Address,
  nonce: Hex,
) {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32,uint256,string,address,address,bytes32"), [
      deployment,
      BigInt(chain),
      kind,
      owner,
      recipient,
      nonce,
    ]),
  );
}
