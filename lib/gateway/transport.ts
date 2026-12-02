import { readFile } from "node:fs/promises";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  getAbiItem,
  http,
  TransactionReceiptNotFoundError,
  TransactionNotFoundError,
  isAddress,
  isAddressEqual,
  keccak256,
  parseAbiParameters,
  stringToHex,
  toHex,
  zeroHash,
} from "viem";
import { getProtocolNetworks } from "../protocol/networks";
import artifacts from "../contracts/local-artifacts.json";
import { sourceAbi, receiverAbi } from "../contracts/abi";
import type { Address, Hex, LocalRoute, Message, TransactionQuote, WalletTransaction } from "./types";

export type LocalDomain = 31337 | 31338;
function rpc(id: LocalDomain) {
  const network = getProtocolNetworks().find((network) => network.local && network.id === id);
  if (!network) throw new Error("Local test domains are disabled.");
  return network.rpc;
}
export function localClient(id: LocalDomain) {
  return createPublicClient({ transport: http(rpc(id), { timeout: 2500, retryCount: 0 }) });
}
const version = keccak256(stringToHex("zeno:encrypted-message:v1"));
export function messageId(route: LocalRoute, owner: Address, nonce: Hex, commitment: Hex, mode: string) {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters("bytes32,uint256,address,uint256,address,address,bytes32,bytes32,address,bool"),
      [
        version,
        BigInt(route.sourceChain),
        route.source,
        BigInt(route.destinationChain),
        route.destination,
        owner,
        nonce,
        commitment,
        owner,
        mode === "compute",
      ],
    ),
  );
}

export async function verifiedRoute(): Promise<LocalRoute> {
  if (process.env.ZENO_LOCAL_CHAINS !== "1") throw new Error("No verified protocol route is configured.");
  const file = process.env.ZENO_GATEWAY_MANIFEST || ".zeno/local-route.json";
  let route: LocalRoute;
  try {
    // This manifest is provisioned alongside the running nodes, outside the build artifact.
    route = JSON.parse(await readFile(/* turbopackIgnore: true */ file, "utf8"));
  } catch {
    throw new Error("Start the local relay to deploy and verify its endpoints.");
  }
  if (
    route.sourceChain !== 31337 ||
    route.destinationChain !== 31338 ||
    !isAddress(route.source) ||
    !isAddress(route.destination) ||
    !isAddress(route.operator)
  )
    throw new Error("Invalid local endpoint configuration.");
  const a = localClient(31337),
    b = localClient(31338);
  const [
    aid,
    bid,
    acode,
    bcode,
    target,
    origin,
    gateway,
    operator,
    sourceReceipt,
    destReceipt,
    unlocked,
    sourceGenesis,
    destGenesis,
  ] = await Promise.all([
    a.getChainId(),
    b.getChainId(),
    a.getCode({ address: route.source }),
    b.getCode({ address: route.destination }),
    a.readContract({ address: route.source, abi: sourceAbi, functionName: "destinationChain" }),
    b.readContract({ address: route.destination, abi: receiverAbi, functionName: "sourceChain" }),
    b.readContract({ address: route.destination, abi: receiverAbi, functionName: "sourceGateway" }),
    b.readContract({ address: route.destination, abi: receiverAbi, functionName: "operator" }),
    a.getTransactionReceipt({ hash: route.sourceTx }),
    b.getTransactionReceipt({ hash: route.destinationTx }),
    createWalletClient({ transport: http(rpc(31338), { retryCount: 0, timeout: 2500 }) }).getAddresses(),
    a.getBlock({ blockNumber: BigInt(0) }),
    b.getBlock({ blockNumber: BigInt(0) }),
  ]);
  if (
    aid !== 31337 ||
    bid !== 31338 ||
    (route.sourceGenesis && route.sourceGenesis !== sourceGenesis.hash) ||
    (route.destinationGenesis && route.destinationGenesis !== destGenesis.hash) ||
    (route.sourceBlock && route.sourceBlock !== sourceReceipt.blockHash) ||
    (route.destinationBlock && route.destinationBlock !== destReceipt.blockHash) ||
    target !== BigInt(31338) ||
    origin !== BigInt(31337) ||
    !isAddressEqual(route.source, gateway) ||
    !isAddressEqual(route.operator, operator) ||
    !unlocked.some((address) => isAddressEqual(address, operator)) ||
    acode !== artifacts.SourceGateway.runtime ||
    bcode !== artifacts.CrossChainReceiver.runtime ||
    sourceReceipt.status !== "success" ||
    destReceipt.status !== "success" ||
    !sourceReceipt.contractAddress ||
    !destReceipt.contractAddress ||
    !isAddressEqual(sourceReceipt.contractAddress, route.source) ||
    !isAddressEqual(destReceipt.contractAddress, route.destination)
  )
    throw new Error("The local test route has changed. Restart the matching test deployment.");
  // Legacy manifests omit genesis and deployment block pins. Always give
  // callers the observed identity of the installation, including after a reset.
  return { ...route, sourceGenesis: sourceGenesis.hash, destinationGenesis: destGenesis.hash,
    sourceBlock: sourceReceipt.blockHash, destinationBlock: destReceipt.blockHash };
}

export async function quoteTransaction(chain: LocalDomain, tx: WalletTransaction): Promise<TransactionQuote> {
  const client = localClient(chain);
  const [gas, price] = await Promise.all([
    client.estimateGas({ account: tx.from, to: tx.to, data: tx.data }),
    client.getGasPrice(),
  ]);
  return { transaction: { ...tx, gas: toHex(gas) }, feeWei: (gas * price).toString() };
}

function sourceData(message: Message) {
  return encodeFunctionData({
    abi: sourceAbi,
    functionName: "send",
    args: [
      message.receiver,
      message.nonce,
      message.commitment,
      message.recipient,
      message.mode === "compute",
    ],
  });
}

export interface TransportAdapter {
  quote(message: Message): Promise<TransactionQuote>;
  inspectSubmission(message: Message, hash: Hex): Promise<"pending" | "reverted" | "confirmed" | "missing">;
  confirmedSource(message: Message): Promise<Hex | null>;
  deliver(message: Message): Promise<Hex>;
  register(message: Message, digest: Hex): Promise<Hex | null>;
}

// Both RPC clients use fixed loopback addresses. A local operator attests to one
// confirmed block; this adapter is intended exclusively for disposable test chains.
export function localTransport(route: LocalRoute): TransportAdapter {
  const source = localClient(31337),
    dest = localClient(31338);
  const wallet = createWalletClient({
    account: route.operator,
    transport: http(rpc(31338), { retryCount: 0, timeout: 3500 }),
  });
  function assertDomain(message: Message) {
    if (
      message.source !== route.sourceChain ||
      message.destination !== route.destinationChain ||
      !isAddressEqual(message.senderEndpoint, route.source) ||
      !isAddressEqual(message.receiver, route.destination) ||
      !isAddressEqual(message.owner, message.recipient) ||
      message.id !== messageId(route, message.owner, message.nonce, message.commitment, message.mode)
    )
      throw new Error("Message domain mismatch.");
  }
  async function deliveryHash(message: Message, block: bigint) {
    const logs = await dest.getLogs({
      address: route.destination,
      event: getAbiItem({ abi: receiverAbi, name: "Delivered" }),
      args: { id: message.id },
      fromBlock: block,
      toBlock: block,
      strict: true,
    });
    const event = logs.find(
      (log) =>
        log.args.payload === message.commitment && isAddressEqual(log.args.recipient, message.recipient),
    );
    if (!event) throw new Error("Destination receipt does not match the committed request.");
    return event.transactionHash;
  }
  return {
    async quote(message) {
      assertDomain(message);
      const data = sourceData(message);
      return quoteTransaction(31337, { from: message.owner, to: route.source, data });
    },
    async inspectSubmission(message, hash) {
      assertDomain(message);
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("Invalid source transaction hash.");
      const tx = await source.getTransaction({ hash }).catch((error) => {
        if (error instanceof TransactionNotFoundError) return null;
        throw error;
      });
      if (!tx) return "missing";
      if (
        !tx.to ||
        !isAddressEqual(tx.from, message.owner) ||
        !isAddressEqual(tx.to, route.source) ||
        tx.input.toLowerCase() !== sourceData(message).toLowerCase()
      )
        throw new Error("Source transaction does not match this request.");
      try {
        const receipt = await source.getTransactionReceipt({ hash });
        return receipt.status === "success" ? "confirmed" : "reverted";
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return "pending";
        throw error;
      }
    },
    async confirmedSource(message) {
      assertDomain(message);
      const block = await source.readContract({
        address: route.source,
        abi: sourceAbi,
        functionName: "sentAt",
        args: [message.id],
      });
      if (!block) return null;
      const logs = await source.getLogs({
        address: route.source,
        event: getAbiItem({ abi: sourceAbi, name: "Dispatched" }),
        args: { id: message.id },
        fromBlock: block,
        toBlock: block,
        strict: true,
      });
      const event = logs.find(
        (log) =>
          isAddressEqual(log.args.sender, message.owner) &&
          isAddressEqual(log.args.receiver, route.destination) &&
          log.args.nonce === message.nonce &&
          log.args.payload === message.commitment &&
          isAddressEqual(log.args.recipient, message.recipient) &&
          log.args.compute === (message.mode === "compute"),
      );
      if (!event) throw new Error("Source event does not match this request.");
      const receipt = await source.getTransactionReceipt({ hash: event.transactionHash });
      if (
        receipt.status !== "success" ||
        receipt.blockHash !== event.blockHash ||
        (await source.getBlock({ blockNumber: block })).hash !== event.blockHash
      )
        throw new Error("Source confirmation is no longer canonical.");
      return event.transactionHash;
    },
    async deliver(message) {
      assertDomain(message);
      const block = await dest.readContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "receivedAt",
        args: [message.id],
      });
      if (block) return deliveryHash(message, block);
      const hash = await wallet.writeContract({
        chain: null,
        address: route.destination,
        abi: receiverAbi,
        functionName: "deliver",
        args: [
          message.id,
          message.owner,
          message.nonce,
          message.commitment,
          message.recipient,
          message.mode === "compute",
        ],
      });
      const receipt = await dest.waitForTransactionReceipt({ hash, timeout: 10000, pollingInterval: 100 });
      if (receipt.status !== "success") throw new Error("Destination execution failed.");
      return deliveryHash(message, receipt.blockNumber);
    },
    async register(message, digest) {
      assertDomain(message);
      const recorded = await dest.readContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "resultOf",
        args: [message.id],
      });
      if (recorded === digest) {
        const received = await dest.readContract({
          address: route.destination,
          abi: receiverAbi,
          functionName: "receivedAt",
          args: [message.id],
        });
        const logs = await dest.getLogs({
          address: route.destination,
          fromBlock: received,
          toBlock: "latest",
          event: {
            type: "event",
            name: "ResultRegistered",
            inputs: [
              { name: "id", type: "bytes32", indexed: true },
              { name: "digest", type: "bytes32", indexed: true },
            ],
          } as const,
          args: { id: message.id, digest },
        });
        return logs[0]?.transactionHash || null;
      }
      if (recorded !== zeroHash || digest === zeroHash)
        throw new Error("Encrypted result reference mismatch.");
      const hash = await wallet.writeContract({
        chain: null,
        address: route.destination,
        abi: receiverAbi,
        functionName: "registerResult",
        args: [message.id, digest],
      });
      if (
        (await dest.waitForTransactionReceipt({ hash, timeout: 10000, pollingInterval: 100 })).status !==
        "success"
      )
        throw new Error("Result registration failed.");
      return hash;
    },
  };
}
