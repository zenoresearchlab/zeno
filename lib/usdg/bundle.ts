import { bytesToHex, getAddress, isAddress, isHash, maxUint256, parseUnits, zeroAddress, zeroHash, type Address, type Hex } from "viem";
import { requestId, statementHash } from "../../proofs/usdg/encoding.mjs";
import type { UsdgDeployment } from "./deployment";

export type UsdgManifest = Extract<UsdgDeployment, { available: true }>;

export interface UsdgTransition {
  kind: 0 | 1 | 2;
  owner: Address;
  recipient: Address;
  nonce: Hex;
  publicAmount: bigint;
  amountCommitment: Hex;
  previousOwner: Hex;
  nextOwner: Hex;
  previousRecipient: Hex;
  nextRecipient: Hex;
}

export interface UsdgBundle {
  version: 1;
  chainId: 4663;
  vault: Address;
  transition: UsdgTransition;
  statement: Hex;
  proof?: Hex;
}

export function parseUsdgAmount(value: string) {
  if (value.length > 80 || !/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(value)) {
    throw new Error("Enter a USDG amount with up to six decimal places.");
  }
  const amount = parseUnits(value, 6);
  if (amount <= BigInt(0) || amount > maxUint256) throw new Error("Amount is outside the USDG range.");
  return amount;
}

export function newUsdgNonce(): Hex {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

export function shieldRequestId(domain: Hex, account: Address, nonce: Hex, amount: bigint): Hex {
  return requestId(domain, { kind: 0, owner: account, recipient: account, nonce, publicAmount: amount, amountCommitment: zeroHash });
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Choose a public holder JSON file.");
  return value as Record<string, unknown>;
}

function word(value: unknown): Hex {
  if (typeof value !== "string" || !isHash(value)) throw new Error("Invalid 32-byte field in the holder file.");
  return value.toLowerCase() as Hex;
}

function address(value: unknown): Address {
  if (typeof value !== "string" || !isAddress(value) || getAddress(value) === zeroAddress) throw new Error("Invalid wallet or vault address.");
  return getAddress(value);
}

export function parseUsdgBundle(raw: unknown, manifest: UsdgManifest): UsdgBundle {
  const file = object(raw);
  const vault = address(file.vault);
  if (file.version !== 1 || file.chainId !== 4663 || vault !== getAddress(manifest.vault)) {
    throw new Error("This holder file belongs to a different vault or network.");
  }
  const t = object(file.transition);
  if (t.kind !== 0 && t.kind !== 1 && t.kind !== 2) throw new Error("Unknown USDG operation.");
  if (typeof t.publicAmount !== "string" || !/^(0|[1-9]\d{0,77})$/.test(t.publicAmount) || BigInt(t.publicAmount) > maxUint256) {
    throw new Error("Invalid base-unit amount in the holder file.");
  }
  const transition: UsdgTransition = {
    kind: t.kind, owner: address(t.owner), recipient: address(t.recipient), nonce: word(t.nonce), publicAmount: BigInt(t.publicAmount),
    amountCommitment: word(t.amountCommitment), previousOwner: word(t.previousOwner), nextOwner: word(t.nextOwner),
    previousRecipient: word(t.previousRecipient), nextRecipient: word(t.nextRecipient),
  };
  const { kind, owner, recipient, nonce, publicAmount, amountCommitment, nextOwner, previousRecipient, nextRecipient } = transition;
  if (nonce === zeroHash || nextOwner === zeroHash || owner === vault || recipient === vault) throw new Error("Invalid USDG transition.");
  if (kind === 1) {
    if (owner === recipient || publicAmount !== BigInt(0) || amountCommitment === zeroHash || nextRecipient === zeroHash) throw new Error("Invalid transfer commitments.");
  } else if (owner !== recipient || publicAmount === BigInt(0) || amountCommitment !== zeroHash || previousRecipient !== zeroHash || nextRecipient !== zeroHash) {
    throw new Error("Invalid Shield or Unshield transition.");
  }
  const statement = statementHash(manifest.domain, transition);
  const bundle: UsdgBundle = { version: 1, chainId: 4663, vault, transition, statement };
  const allowed = ["version", "chainId", "vault", "transition", file.proof === undefined ? "statement" : "proof"];
  if (Object.keys(file).some(key => !allowed.includes(key)) || Object.keys(t).some(key => !(Object.hasOwn(transition, key)))) {
    throw new Error("Choose an execution or approval file exported by the holder tool.");
  }
  if (file.proof === undefined) {
    if (kind !== 1 || word(file.statement) !== statement) throw new Error("Approval does not match this transfer and vault.");
    return bundle;
  }
  const expectedBytes = 32 * (kind === 1 ? 30 : 21);
  if (typeof file.proof !== "string" || file.proof.length !== 2 + expectedBytes * 2 || !/^0x[0-9a-f]+$/i.test(file.proof)) {
    throw new Error("Invalid Groth16 execution proof.");
  }
  return { ...bundle, proof: file.proof as Hex };
}
