import {
  createPublicClient, custom, decodeFunctionResult, encodeFunctionData, erc20Abi, getAddress, isAddressEqual,
  isHash, keccak256, maxUint256, numberToHex, parseAbi, toHex, zeroHash, type Address, type Hex,
} from "viem";
import type { EthereumProvider } from "../dashboard/network";
import type { UsdgDeployment } from "./deployment";
import { statementHash } from "../../proofs/usdg/encoding.mjs";
import type { UsdgBundle, UsdgManifest } from "./bundle";
import { mainnetUsdg, implementationSlot } from "./constants";

export * from "./bundle";
type Deposit = { nonce: Hex; amount: bigint };
export type UsdgAction =
  | ({ type: "allow" } & Deposit)
  | ({ type: "deposit" } & Deposit)
  | { type: "refund"; id: Hex }
  | { type: "execute" | "accept" | "revoke"; bundle: UsdgBundle };

const chainId = 4663;
const vaultAbi = parseAbi([
  "struct Transition { uint8 kind; address owner; address recipient; bytes32 nonce; uint256 publicAmount; bytes32 amountCommitment; bytes32 previousOwner; bytes32 nextOwner; bytes32 previousRecipient; bytes32 nextRecipient; }",
  "function domainSeparator() view returns (bytes32)",
  "function balanceRef(address) view returns (bytes32)",
  "function paused() view returns (bool)",
  "function pendingShields(bytes32) view returns (address owner, uint256 amount)",
  "function incomingApproval(address,bytes32) view returns (bool)",
  "function statementHash(Transition t) view returns (bytes32)",
  "function requestShield(bytes32 nonce,uint256 amount) returns (bytes32)",
  "function cancelShield(bytes32 id)",
  "function execute(Transition t,bytes proof) returns (bytes32)",
  "function setIncomingApproval(bytes32 statement,bool approved)",
]);
const publicClient = (provider: EthereumProvider) => createPublicClient({ transport: custom(provider, { retryCount: 0 }) });
type WalletReader = ReturnType<typeof publicClient>;

async function requireChain(client: WalletReader) {
  if (await client.getChainId() !== chainId) throw new Error("Switch your wallet to Robinhood Mainnet.");
}

async function requireSigner(provider: EthereumProvider, account: Address) {
  const [chain, accounts] = await Promise.all([provider.request({ method: "eth_chainId" }), provider.request({ method: "eth_accounts" })]);
  if (typeof chain !== "string" || BigInt(chain) !== BigInt(chainId) || !Array.isArray(accounts)
    || typeof accounts[0] !== "string" || getAddress(accounts[0]) !== getAddress(account)) {
    throw new Error("Reconnect the signed-in wallet on Robinhood Mainnet.");
  }
}

export async function readUsdgAccount(provider: EthereumProvider, manifest: UsdgManifest, account: Address) {
  const client = publicClient(provider);
  await requireChain(client);
  const token = { address: manifest.token, abi: erc20Abi };
  const vault = { address: manifest.vault, abi: vaultAbi };
  const [balance, allowance, balanceRef, paused, domain] = await Promise.all([
    client.readContract({ ...token, functionName: "balanceOf", args: [account] }),
    client.readContract({ ...token, functionName: "allowance", args: [account, manifest.vault] }),
    client.readContract({ ...vault, functionName: "balanceRef", args: [account] }),
    client.readContract({ ...vault, functionName: "paused" }),
    client.readContract({ ...vault, functionName: "domainSeparator" }),
  ]);
  if (domain !== manifest.domain) throw new Error("Wallet RPC returned a different USDG vault.");
  return { balance, allowance, balanceRef, paused };
}

export async function readPendingShield(provider: EthereumProvider, manifest: UsdgManifest, id: Hex) {
  const client = publicClient(provider);
  await requireChain(client);
  const [owner, amount] = await client.readContract({ abi: vaultAbi, address: manifest.vault, functionName: "pendingShields", args: [id] });
  return { owner, amount };
}

export async function readUsdgApproval(provider: EthereumProvider, manifest: UsdgManifest, bundle: UsdgBundle) {
  const client = publicClient(provider);
  await requireChain(client);
  return client.readContract({ abi: vaultAbi, address: manifest.vault, functionName: "incomingApproval", args: [bundle.transition.recipient, bundle.statement] });
}

async function verifyCurrentDeployment(client: WalletReader, selected: UsdgManifest) {
  const response = await fetch("/api/protocol/usdg", { cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (response.status === 401) throw new Error("Your wallet session expired. Sign in again before submitting a transaction.");
  if (!response.ok) throw new Error("Could not recheck the USDG deployment. Reconnect and try again.");
  const fresh: UsdgDeployment = await response.json();
  if (!fresh.available) throw new Error(fresh.reason);
  if (fresh.chainId !== chainId || !isAddressEqual(fresh.token, mainnetUsdg) || fresh.domain !== selected.domain ||
      !isAddressEqual(fresh.vault, selected.vault) || fresh.vaultCodeHash !== selected.vaultCodeHash ||
      !isAddressEqual(fresh.verifier, selected.verifier) || fresh.verifierCodeHash !== selected.verifierCodeHash ||
      fresh.proxyCodeHash !== selected.proxyCodeHash || !isAddressEqual(fresh.implementation, selected.implementation) ||
      fresh.implementationCodeHash !== selected.implementationCodeHash ||
      fresh.artifactManifestSha256 !== selected.artifactManifestSha256) {
    throw new Error("The verified deployment changed. Review the updated vault before signing.");
  }
  const [checkpoint, vault, verifier, proxy, implementation, slot] = await Promise.all([
    client.getBlock({ blockNumber: BigInt(fresh.blockNumber) }),
    client.getCode({ address: fresh.vault }), client.getCode({ address: fresh.verifier }),
    client.getCode({ address: fresh.token }), client.getCode({ address: fresh.implementation }),
    client.getStorageAt({ address: fresh.token, slot: implementationSlot }),
  ]);
  if (checkpoint.hash !== fresh.blockHash || !vault || keccak256(vault) !== fresh.vaultCodeHash ||
      !verifier || keccak256(verifier) !== fresh.verifierCodeHash || !proxy || keccak256(proxy) !== fresh.proxyCodeHash ||
      !implementation || keccak256(implementation) !== fresh.implementationCodeHash ||
      slot !== toHex(BigInt(fresh.implementation), { size: 32 })) {
    throw new Error("Wallet RPC disagrees with the verified Robinhood deployment.");
  }
  return fresh;
}

async function prepareCall(client: WalletReader, manifest: UsdgManifest, owner: Address, action: UsdgAction) {
  const vault = { abi: vaultAbi, address: manifest.vault };
  if (action.type === "allow" || action.type === "deposit") {
    if (!isHash(action.nonce) || action.nonce === zeroHash || action.amount <= BigInt(0) || action.amount > maxUint256) throw new Error("Invalid deposit amount or nonce.");
    const paused = await client.readContract({ ...vault, functionName: "paused" });
    if (paused || manifest.issuerPaused) throw new Error("USDG deposits are paused.");
    if (action.type === "allow") return { to: manifest.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [manifest.vault, action.amount] }) };
    return { to: manifest.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: "requestShield", args: [action.nonce, action.amount] }) };
  }
  if (action.type === "refund") return { to: manifest.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: "cancelShield", args: [action.id] }) };
  const { bundle } = action;
  const t = bundle.transition;
  if (!isAddressEqual(bundle.vault, manifest.vault) || statementHash(manifest.domain, t) !== bundle.statement) throw new Error("Holder file is bound to a different vault or state.");
  if (action.type === "execute") {
    if (!bundle.proof || !isAddressEqual(owner, t.owner)) throw new Error("The owner must submit their execution proof.");
    return { to: manifest.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: "execute", args: [t, bundle.proof] }) };
  }
  if (bundle.proof || t.kind !== 1 || !isAddressEqual(owner, t.recipient)) throw new Error("Use the approval file generated by the recipient's holder tool.");
  const onchain = await client.readContract({ ...vault, functionName: "statementHash", args: [t] });
  if (onchain !== bundle.statement) throw new Error("Vault statement differs from the holder file.");
  if (action.type === "accept") {
    const [sender, recipient, paused] = await Promise.all([
      client.readContract({ ...vault, functionName: "balanceRef", args: [t.owner] }),
      client.readContract({ ...vault, functionName: "balanceRef", args: [t.recipient] }),
      client.readContract({ ...vault, functionName: "paused" }),
    ]);
    if (paused || sender !== t.previousOwner || recipient !== t.previousRecipient) throw new Error("Transfer is paused or the balance changed. Prepare a fresh transfer.");
  }
  return { to: manifest.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: "setIncomingApproval", args: [onchain, action.type === "accept"] }) };
}

export async function sendUsdgAction(provider: EthereumProvider, selected: UsdgManifest, account: Address, action: UsdgAction): Promise<Hex> {
  const client = publicClient(provider);
  await requireSigner(provider, account);
  const manifest = await verifyCurrentDeployment(client, selected);
  const tx = await prepareCall(client, manifest, account, action);
  const simulated = await client.call({ ...tx, account }).catch(() => {
    const guidance = {
      allow: "Check the USDG token status and wallet connection.",
      deposit: "Check your USDG balance, allowance and the remaining vault capacity.",
      refund: "Check that this deposit is still pending and the issuer permits transfers.",
      execute: "Check the current balance references, proof release and any required deposit or recipient approval.",
      accept: "Check the current recipient and transfer statement.",
      revoke: "Check the current recipient and transfer statement.",
    };
    throw new Error("The wallet could not simulate this transaction. " + guidance[action.type]);
  });
  if (action.type === "allow" && (!simulated.data || !decodeFunctionResult({ abi: erc20Abi, functionName: "approve", data: simulated.data }))) {
    throw new Error("USDG declined the allowance.");
  }
  await requireSigner(provider, account);
  const hash = await provider.request({ method: "eth_sendTransaction", params: [{ ...tx, from: account, chainId: numberToHex(chainId), value: "0x0" }] });
  if (typeof hash !== "string" || !isHash(hash)) throw new Error("Wallet returned no transaction hash. Check wallet activity before signing again.");
  return hash;
}

export async function readUsdgReceipt(provider: EthereumProvider, hash: Hex): Promise<"pending" | "success" | "reverted"> {
  const client = publicClient(provider);
  await requireChain(client);
  const receipt = await client.request({ method: "eth_getTransactionReceipt", params: [hash] });
  if (!receipt) return "pending";
  const finalized = await client.getBlock({ blockTag: "finalized" });
  if (finalized.number === null || finalized.number < BigInt(receipt.blockNumber)) return "pending";
  const block = await client.getBlock({ blockNumber: BigInt(receipt.blockNumber) });
  if (block.hash !== receipt.blockHash) return "pending";
  if (receipt.status === "0x0") return "reverted";
  if (receipt.status !== "0x1") throw new Error("Wallet RPC returned an incomplete receipt.");
  return "success";
}
