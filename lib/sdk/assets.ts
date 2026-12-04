"use client";

import {
  bytesToHex,
  decodeFunctionData,
  encodeFunctionData,
  getAddress,
  isAddressEqual,
  parseAbi,
  parseUnits,
  toHex,
  zeroAddress,
  zeroHash,
} from "viem";
import {
  assetBinding,
  assetKinds,
  type AssetKind,
  type AssetOperation,
  type AssetSnapshot,
  type PreparedAsset,
} from "../assets/types";
import { checkAssetAdmission } from "../assets/admission-policy";
import { assetChainProfile, computeAssetRequestId } from "../assets/domain";
import { encryptAssetUnits, type AssetPublicContext } from "../assets/asset-client-crypto";
import { engineFetch } from "../engine/client";
import type { EthereumProvider } from "../dashboard/network";
import type { Address, Hex, TransactionQuote } from "../gateway/types";

const endpoint = "/api/protocol/assets";
const call = <T>(action: string, data: object = {}) => engineFetch<T>(endpoint, { action, ...data });
const walletAbi = parseAbi([
  "function approve(address spender,uint256 value)",
  "function faucet()",
  "function request(uint8 action,address recipient,bytes32 nonce,bytes32 cipher,uint256 publicAmount)",
  "function cancel(bytes32 id)",
]);
const settlementAbi = parseAbi([
  "function settle(bytes32 id,bytes32 prevOwner,bytes32 nextOwner,bytes32 prevRecipient,bytes32 nextRecipient)",
]);
const rpcQuantity = (value: unknown): value is Hex =>
  typeof value === "string" && /^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value);

export function isSettlementOperator(state: AssetSnapshot | null) {
  return (
    !!state?.available &&
    (state.chain === 4663 || state.chain === 46630) &&
    !!state.operatorWallet &&
    isAddressEqual(state.wallet, state.operatorWallet)
  );
}

export function canCancelAssetRequest(state: AssetSnapshot | null, op: AssetOperation) {
  return (
    !!state?.deployment &&
    op.chain === state.chain &&
    isAddressEqual(op.owner, state.wallet) &&
    !!op.sourceTx &&
    !op.settlementTx &&
    (op.status === "pending" || op.status === "failed")
  );
}

async function checkActiveWallet(provider: EthereumProvider, wallet: Address, chainId: number) {
  const [accounts, chain] = await Promise.all([
    provider.request({ method: "eth_accounts" }),
    provider.request({ method: "eth_chainId" }),
  ]);
  if (
    !Array.isArray(accounts) ||
    !accounts.length ||
    !isAddressEqual(accounts[0], wallet) ||
    !rpcQuantity(chain) ||
    BigInt(chain) !== BigInt(chainId)
  )
    throw new Error("Reconnect the account on the selected network.");
}

async function sendReviewedTransaction(
  provider: EthereumProvider,
  tx: TransactionQuote["transaction"] & { chainId: Hex },
) {
  const hash = await provider.request({ method: "eth_sendTransaction", params: [tx] });
  if (typeof hash !== "string" || !/^0x[\da-f]{64}$/i.test(hash))
    throw new Error("No transaction hash received. Check Activity before signing again.");
  return hash as Hex;
}

export function assetUnits(value: string) {
  if (!/^\d+(\.\d{1,6})?$/.test(value.trim()))
    throw new Error("Enter an amount with up to six decimal places.");
  const units = parseUnits(value.trim(), 6);
  if (units <= BigInt(0)) throw new Error("Enter an amount greater than zero.");
  return units;
}
export type AssetIntent = { kind: AssetKind; amount: string; recipient?: string };

export const assetClient = {
  snapshot: () => engineFetch<AssetSnapshot>(endpoint),
  async prepare(state: AssetSnapshot, intent: AssetIntent): Promise<PreparedAsset> {
    const profile = assetChainProfile(state.chain);
    if (!profile || !state.available || !state.deployment)
      throw new Error(state.reason || "The asset deployment is unavailable on this network.");
    const { kind } = intent;
    if (kind === "bridge" && (!profile.bridgeChain || state.bridgeChain === null))
      throw new Error("There is no verified confidential bridge on this network.");
    if ((kind === "shield" || kind === "unshield") && state.chain !== profile.canonicalChain)
      throw new Error("Select the custody network to shield or unshield mock USDC.");
    const units = assetUnits(intent.amount);
    if (units > BigInt(state.maxUnits)) throw new Error("Amount exceeds the development asset limit.");
    const recipient = getAddress(intent.recipient || state.wallet);
    if (recipient === zeroAddress) throw new Error("Enter a nonzero recipient address.");
    if (state.admission)
      checkAssetAdmission(state.admission, kind, state.chain === profile.canonicalChain,
        isAddressEqual(state.wallet, recipient), units);
    const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    if (kind === "shield" || kind === "unshield") {
      return call("prepare", { kind, recipient, nonce, publicUnits: units.toString() });
    }
    const context = await call<AssetPublicContext>("context");
    const binding = assetBinding(state.deployment, state.chain, kind, state.wallet, recipient, nonce);
    const sealed = await encryptAssetUnits(context, units, binding);
    return call("prepare", { kind, recipient, nonce, sealed });
  },
  quote: (id: Hex) => call<PreparedAsset>("quote", { id }),
  resume: (id: Hex, submittedTx?: Hex) => call<AssetOperation>("resume", { id, submittedTx }),
  reveal: () => call<{ units: string }>("reveal"),
  details: (id: Hex) => call<{ units: string }>("details", { id }),
  grant: (id: Hex, reader: Address, purpose: string, expiresAt: number) =>
    call<{ ok: true }>("grant", { id, reader, purpose, expiresAt }),
  revoke: (id: Hex, reader: Address) => call<{ ok: true }>("revoke", { id, reader }),
  faucet: () => call<TransactionQuote>("faucet"),
  cancel: (id: Hex) => call<TransactionQuote>("cancel", { id }),
  operatorQuote: (id: Hex) =>
    call<{ quote: TransactionQuote; operation: AssetOperation }>("operatorQuote", { id }),
  async signSettlement(
    provider: EthereumProvider,
    state: AssetSnapshot,
    quote: TransactionQuote,
    operation: AssetOperation,
  ) {
    const tx = quote.transaction as TransactionQuote["transaction"] & {
      gasPrice?: Hex;
      chainId?: Hex;
      nonce?: Hex;
    };
    if (
      !isSettlementOperator(state) ||
      operation.chain !== state.chain ||
      operation.destination !== state.chain ||
      operation.kind === "bridge" ||
      operation.status !== "pending" ||
      !operation.sourceTx ||
      operation.settlementTx ||
      !state.canonical ||
      !tx.to ||
      !isAddressEqual(tx.to, state.canonical) ||
      !isAddressEqual(tx.from, state.wallet) ||
      !rpcQuantity(tx.chainId) ||
      BigInt(tx.chainId) !== BigInt(state.chain) ||
      tx.value !== "0x0" ||
      !rpcQuantity(tx.gas) ||
      !rpcQuantity(tx.gasPrice) ||
      BigInt(tx.gas) <= BigInt(0) ||
      BigInt(tx.gasPrice) <= BigInt(0) ||
      !/^[1-9]\d*$/.test(quote.feeWei) ||
      BigInt(tx.gas) * BigInt(tx.gasPrice) !== BigInt(quote.feeWei) ||
      Object.keys(tx).some(
        (key) => !["from", "to", "data", "gas", "gasPrice", "chainId", "value", "nonce"].includes(key),
      )
    )
      throw new Error("Settlement does not match the operator, chain, vault or reviewed fee.");
    const decoded = decodeFunctionData({ abi: settlementAbi, data: tx.data });
    const [id, prevOwner, nextOwner, prevRecipient, nextRecipient] = decoded.args;
    if (
      id !== operation.id ||
      nextOwner === zeroHash ||
      nextOwner === prevOwner ||
      (operation.kind === "send"
        ? nextRecipient === zeroHash || nextRecipient === prevRecipient
        : prevRecipient !== zeroHash || nextRecipient !== zeroHash) ||
      encodeFunctionData({ abi: settlementAbi, functionName: "settle", args: decoded.args }).toLowerCase() !==
        tx.data.toLowerCase()
    )
      throw new Error("Settlement calldata does not match the confirmed asset request.");
    await checkActiveWallet(provider, state.wallet, state.chain);
    if (tx.nonce !== undefined) {
      const pending = await provider.request({
        method: "eth_getTransactionCount",
        params: [state.wallet, "pending"],
      });
      if (!rpcQuantity(tx.nonce) || !rpcQuantity(pending) || BigInt(tx.nonce) !== BigInt(pending))
        throw new Error("The operator nonce changed. Review a fresh settlement quote.");
    }
    // A different settlement can change a balance commitment while this preview is open.
    // Check the exact reviewed calldata against the wallet's pending state before signing.
    const check = await provider.request({
      method: "eth_call",
      params: [
        { from: tx.from, to: tx.to, data: tx.data, value: tx.value, gas: tx.gas, gasPrice: tx.gasPrice },
        "pending",
      ],
    });
    if (check !== "0x")
      throw new Error("The settlement simulation failed. Refresh the queue and review a new quote.");
    return sendReviewedTransaction(provider, { ...tx, chainId: tx.chainId });
  },
  async sign(
    provider: EthereumProvider,
    state: AssetSnapshot,
    quote: TransactionQuote,
    stage: "faucet" | "approve" | "request" | "cancel",
    op?: AssetOperation,
    reviewedAmount?: string,
  ) {
    const { transaction } = quote;
    const tokenCall = stage === "faucet" || stage === "approve";
    const profile = assetChainProfile(state.chain);
    const canonical = profile?.canonicalChain === state.chain;
    const target = tokenCall ? state.token : canonical ? state.canonical : state.satellite;
    if (
      (!state.available && stage !== "cancel") ||
      !target ||
      !profile ||
      (state.canonicalChain !== undefined && state.canonicalChain !== profile.canonicalChain) ||
      (tokenCall && !canonical) ||
      !transaction.to ||
      !isAddressEqual(transaction.to, target) ||
      !isAddressEqual(transaction.from, state.wallet) ||
      BigInt(transaction.value || "0") !== BigInt(0)
    )
      throw new Error("This transaction does not match the active asset deployment.");
    const decoded = decodeFunctionData({ abi: walletAbi, data: transaction.data });
    if (decoded.functionName !== stage)
      throw new Error("The quoted transaction changed. Review the request again.");
    if (stage !== "faucet" && (!op || !isAddressEqual(op.owner, state.wallet) || op.chain !== state.chain)) {
      throw new Error("The request belongs to another wallet or network.");
    }
    if (
      decoded.functionName === "approve" &&
      (!state.canonical ||
        !isAddressEqual(decoded.args[0], state.canonical) ||
        decoded.args[1] !== assetUnits(reviewedAmount || "") ||
        decoded.args[1] > BigInt(state.maxUnits) ||
        op?.kind !== "shield")
    ) {
      throw new Error("Unexpected token allowance.");
    }
    if (decoded.functionName === "cancel") {
      if (!op || !canCancelAssetRequest(state, op))
        throw new Error("Select a confirmed request that still awaits settlement on this network.");
      const expected = encodeFunctionData({ abi: walletAbi, functionName: "cancel", args: [op.id] });
      if (transaction.data.toLowerCase() !== expected.toLowerCase())
        throw new Error("Unexpected cancellation request.");
    }
    if (decoded.functionName === "approve" && state.admission)
      checkAssetAdmission(state.admission, "shield", canonical, true, decoded.args[1]);
    if (decoded.functionName === "request") {
      const [kind, recipient, nonce, cipher, publicUnits] = decoded.args;
      if (
        !op ||
        !state.token ||
        !state.canonical ||
        ((op.kind === "shield" || op.kind === "unshield") && !canonical) ||
        (op.kind === "bridge" &&
          (!profile.bridgeChain || state.bridgeChain === null || op.destination !== profile.bridgeChain)) ||
        assetKinds[kind] !== op.kind ||
        !isAddressEqual(recipient, op.recipient) ||
        publicUnits !==
          (op.kind === "send" || op.kind === "bridge" ? BigInt(0) : assetUnits(reviewedAmount || "")) ||
        computeAssetRequestId(
          { token: state.token, canonical: state.canonical, satellite: state.satellite },
          profile.chain,
          state.wallet,
          kind,
          recipient,
          nonce,
          cipher,
          publicUnits,
        ) !== op.id
      ) {
        throw new Error("The wallet transaction does not match the reviewed operation.");
      }
      if (state.admission)
        checkAssetAdmission(state.admission, op.kind, canonical, isAddressEqual(recipient, state.wallet), publicUnits);
    }
    await checkActiveWallet(provider, state.wallet, state.chain);
    return sendReviewedTransaction(provider, { ...transaction, chainId: toHex(profile.chain) });
  },
  async wait(provider: EthereumProvider, hash: Hex) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const receipt = (await provider.request({
        method: "eth_getTransactionReceipt",
        params: [hash],
      })) as null | { status: string; transactionHash: string };
      if (receipt) {
        if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase() || receipt.status !== "0x1")
          throw new Error("The wallet transaction did not confirm successfully.");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("Confirmation is still pending. Check the transaction in your wallet before continuing.");
  },
};
