import {
  createPublicClient, custom, isAddressEqual, isHash, parseAbi, parseEventLogs, zeroAddress, zeroHash,
  type Address, type Hex,
} from "viem";
import type { EthereumProvider } from "../dashboard/network";
import { shieldRequestId, type UsdgManifest } from "./bundle";

const abi = parseAbi([
  "event ShieldRequested(bytes32 indexed id,address indexed owner,bytes32 indexed nonce,uint256 amount)",
  "function domainSeparator() view returns (bytes32)",
  "function pendingShields(bytes32) view returns (address owner,uint256 amount)",
]);

export async function recoverShieldReceipt(
  provider: EthereumProvider, manifest: UsdgManifest, account: Address, txHash: string,
): Promise<{ id: Hex; nonce: Hex; amount: bigint; pending: boolean }> {
  const hash = txHash.trim().toLowerCase();
  if (!isHash(hash)) throw new Error("Enter the 32-byte transaction hash of the original Shield deposit.");
  const client = createPublicClient({ transport: custom(provider, { retryCount: 0 }), cacheTime: 0 });
  if (manifest.chainId !== 4663 || await client.getChainId() !== 4663)
    throw new Error("Switch your wallet to Robinhood Mainnet.");
  const receipt = await client.request({ method: "eth_getTransactionReceipt", params: [hash] });
  if (!receipt) throw new Error("The deposit transaction has no receipt yet. Check the hash and try again after finalization.");
  if (receipt.transactionHash !== hash || receipt.status !== "0x1")
    throw new Error("The transaction has no successful Shield deposit receipt.");
  const height = BigInt(receipt.blockNumber);
  const [finalized, included, checkpoint] = await Promise.all([
    client.getBlock({ blockTag: "finalized" }), client.getBlock({ blockNumber: height }),
    client.getBlock({ blockNumber: BigInt(manifest.blockNumber) }),
  ]);
  if (checkpoint.hash !== manifest.blockHash) throw new Error("Wallet RPC disagrees with the verified Robinhood deployment.");
  if (finalized.number === null || finalized.number < height || included.hash !== receipt.blockHash)
    throw new Error("The deposit receipt is awaiting canonical finalization.");
  const events = parseEventLogs({
    abi, eventName: "ShieldRequested", strict: true,
    logs: receipt.logs.filter(log => !log.removed && log.transactionHash === hash && log.blockHash === receipt.blockHash &&
      isAddressEqual(log.address, manifest.vault)),
  }).filter(event => isAddressEqual(event.args.owner, account));
  if (events.length === 0) throw new Error("This transaction contains no Shield deposit for your wallet at this vault.");
  if (events.length > 1) throw new Error("This transaction contains several Shield deposits. Use the individual request ID to look up a refund.");
  const { id, nonce, amount } = events[0].args;
  if (nonce === zeroHash || amount <= BigInt(0) || shieldRequestId(manifest.domain, account, nonce, amount) !== id)
    throw new Error("The deposit event does not match the verified vault proof domain.");

  const contract = { abi, address: manifest.vault };
  const [domain, [owner, currentAmount]] = await Promise.all([
    client.readContract({ ...contract, functionName: "domainSeparator" }),
    client.readContract({ ...contract, functionName: "pendingShields", args: [id] }),
  ]);
  if (domain !== manifest.domain || await client.getChainId() !== 4663)
    throw new Error("Wallet RPC no longer matches the verified USDG vault.");
  const pending = isAddressEqual(owner, account) && currentAmount === amount;
  if (!pending && (!isAddressEqual(owner, zeroAddress) || currentAmount !== BigInt(0)))
    throw new Error("The current vault deposit differs from the confirmed receipt.");
  return { id, nonce, amount, pending };
}
