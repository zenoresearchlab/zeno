import {
  createWalletClient,
  encodeFunctionData,
  toHex,
  zeroAddress,
  zeroHash,
  getAbiItem,
  http,
  isAddress,
  isAddressEqual,
  isHash,
  parseAbi,
  toEventSelector,
  type Address,
  type Hex,
} from "viem";
import { getProtocolNetworks } from "../protocol/networks";
import { localClient, verifiedRoute, type LocalDomain } from "../gateway/transport";
import type { LocalRoute, TransactionQuote, WalletTransaction } from "../gateway/types";
import { maxAssetUnits, type AssetChain, type CustodyAccounting } from "./types";
import {
  currentRobinhoodManifest,
  getPublicOperatorAccess,
  isRobinhoodChain,
  robinhoodClient,
  publicOperatorMode,
  type RobinhoodChain,
  selectedPublicAssetChain,
} from "./robinhood";
import { estimateOperatorFee, submitOperatorSettlement } from "./operator";
import artifacts from "../contracts/asset-artifacts.json";
import { computeAssetRequestId } from "./domain";

export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function transfer(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function claimed(address) view returns (bool)",
  "function faucet()",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
]);
export const assetAbi = parseAbi([
  "function canonicalChain() view returns (uint256)",
  "function canonicalToken() view returns (address)",
  "function peer() view returns (address)",
  "function peerChain() view returns (uint256)",
  "function operator() view returns (address)",
  "function maxBacking() view returns (uint256)",
  "function backing() view returns (uint256)",
  "function pendingDeposits() view returns (uint256)",
  "function balanceRef(address) view returns (bytes32)",
  "function requests(bytes32) view returns (address owner,address recipient,uint8 kind,bytes32 cipher,uint256 publicAmount,uint8 status)",
  "function requestedAt(bytes32) view returns (uint256)",
  "function settledAt(bytes32) view returns (uint256)",
  "function cancelledAt(bytes32) view returns (uint256)",
  "function receivedAt(bytes32) view returns (uint256)",
  "function request(uint8 kind,address recipient,bytes32 nonce,bytes32 cipher,uint256 publicAmount) returns (bytes32)",
  "function cancel(bytes32 id)",
  "function settle(bytes32 id,bytes32 prevOwner,bytes32 nextOwner,bytes32 prevRecipient,bytes32 nextRecipient)",
  "function receiveBridge(bytes32 id,address owner,address recipient,bytes32 nonce,bytes32 cipher,bytes32 prevRecipient,bytes32 nextRecipient)",
  "event Requested(bytes32 indexed id,address indexed owner,address indexed recipient,uint8 kind,bytes32 nonce,bytes32 cipher,uint256 publicAmount)",
  "event Settled(bytes32 indexed id,bytes32 ownerRef,bytes32 recipientRef)",
  "event BridgeReceived(bytes32 indexed id,address indexed recipient,bytes32 recipientRef)",
  "event Cancelled(bytes32 indexed id)",
]);

export type AssetRoute = Omit<LocalRoute, "sourceChain" | "destinationChain"> & {
  sourceChain: AssetChain;
  destinationChain: AssetChain;
  assets: {
    token: Address;
    canonical: Address;
    satellite: Address;
    tokenTx: Hex;
    canonicalTx: Hex;
    satelliteTx: Hex;
  };
};
export function assetEndpoint(route: AssetRoute, chain: AssetChain) {
  if (chain === route.sourceChain) return route.assets.canonical;
  if (chain === route.destinationChain) return route.assets.satellite;
  throw new Error("The selected chain is outside this asset deployment.");
}
export function assetClient(chain: AssetChain) {
  return isRobinhoodChain(chain) ? robinhoodClient(chain) : localClient(chain);
}

// All liabilities, including remote balances and in-flight bridge debits, are
// backed on the canonical chain. Direct token transfers are merely surplus.
export async function readCustodyAccounting(route: AssetRoute): Promise<CustodyAccounting> {
  const chain = route.sourceChain;
  const standalone = isRobinhoodChain(chain);
  const client = assetClient(chain);
  const block = await client.getBlock({ blockTag: standalone ? "finalized" : "latest" });
  if (block.number === null || !block.hash) throw new Error("Canonical custody block unavailable.");
  const blockNumber = block.number;
  const vault = { address: route.assets.canonical, abi: assetAbi, blockNumber } as const;
  const [escrow, backing, pending, limit] = await Promise.all([
    client.readContract({
      address: route.assets.token,
      abi: tokenAbi,
      functionName: "balanceOf",
      args: [vault.address],
      blockNumber,
    }),
    client.readContract({ ...vault, functionName: "backing" }),
    client.readContract({ ...vault, functionName: "pendingDeposits" }),
    client.readContract({ ...vault, functionName: "maxBacking" }),
  ]);
  if ((await client.getBlock({ blockNumber })).hash !== block.hash)
    throw new Error("The canonical custody block changed. Retry the accounting check.");
  const liabilities = backing + pending;
  // Pending local deposits reserve issuance capacity at request time. On a
  // standalone deployment they remain refundable until the operator credits them.
  const reserved = standalone ? backing : liabilities;
  if (escrow < liabilities || limit !== maxAssetUnits || reserved > limit)
    throw new Error("Canonical mock asset custody is inconsistent. Settlement is paused.");
  return {
    chain,
    blockNumber: blockNumber.toString(),
    blockHash: block.hash,
    escrowUnits: escrow.toString(),
    backingUnits: backing.toString(),
    pendingDepositUnits: pending.toString(),
    surplusUnits: (escrow - liabilities).toString(),
    shieldHeadroomUnits: (limit - reserved).toString(),
    maxBackingUnits: limit.toString(),
  };
}

export function checkShieldCapacity(custody: CustodyAccounting, units: bigint) {
  if (units > BigInt(custody.shieldHeadroomUnits))
    throw new Error("The Shield amount exceeds the available mock asset issuance capacity.");
}

export async function quoteAssetTransaction(
  chain: AssetChain,
  tx: WalletTransaction,
): Promise<TransactionQuote> {
  const client = assetClient(chain);
  const [reported, gas, price] = await Promise.all([
    client.getChainId(),
    client.estimateGas({ account: tx.from, to: tx.to, data: tx.data }),
    client.getGasPrice(),
  ]);
  if (reported !== chain) throw new Error("Unexpected asset RPC chain.");
  return { transaction: { ...tx, gas: toHex(gas) }, feeWei: (gas * price).toString() };
}
export async function writeAssetSettlement(
  route: AssetRoute,
  chain: AssetChain,
  args: readonly [Hex, Hex, Hex, Hex, Hex],
) {
  const endpoint = assetEndpoint(route, chain);
  if (!isRobinhoodChain(chain)) {
    // Local Shields already reserved their capacity on deposit.
    await readCustodyAccounting(route);
    return assetOperator(chain, route).writeContract({
      chain: null,
      address: endpoint,
      abi: assetAbi,
      functionName: "settle",
      args,
    });
  }
  if (publicOperatorMode() !== "file") throw new Error("The operator confirms settlements in its wallet.");
  const data = await eligibleSettlementData(route, chain, args);
  return submitOperatorSettlement(chain, route.operator, endpoint, args[0], data);
}

type SettlementArgs = readonly [Hex, Hex, Hex, Hex, Hex];
async function eligibleSettlementData(route: AssetRoute, chain: RobinhoodChain, args: SettlementArgs) {
  if (selectedPublicAssetChain() !== chain)
    throw new Error("Public settlement is not enabled for this network.");
  const manifest = await currentRobinhoodManifest(chain);
  const endpoint = assetEndpoint(route, chain);
  if (!isAddressEqual(endpoint, manifest.endpoint) || !isAddressEqual(route.operator, manifest.operator))
    throw new Error("Settlement contract or operator differs from the verified installation.");
  if (!(await assetEventTx(route, chain, args[0], "Requested")))
    throw new Error("The source request is not finalized.");
  const client = assetClient(chain);
  const request = await client.readContract({
    address: endpoint,
    abi: assetAbi,
    functionName: "requests",
    args: [args[0]],
  });
  if (
    !getPublicOperatorAccess(chain, request[0]) ||
    !getPublicOperatorAccess(chain, request[1]) ||
    request[2] === 2 ||
    request[5] !== 1
  )
    throw new Error("This request is not eligible for sponsored settlement.");
  const custody = await readCustodyAccounting(route);
  if (request[2] === 0) checkShieldCapacity(custody, request[4]);
  return encodeFunctionData({ abi: assetAbi, functionName: "settle", args });
}

// The server returns exactly the transaction for a single verified intent.
// The operator's external wallet supplies its own signature and broadcasts.
export async function quoteWalletSettlement(
  route: AssetRoute,
  chain: AssetChain,
  signer: Address,
  args: SettlementArgs,
) {
  if (
    !isRobinhoodChain(chain) ||
    publicOperatorMode() !== "wallet" ||
    !isAddressEqual(signer, route.operator)
  )
    throw new Error("Connect the configured settlement operator wallet on Robinhood Chain.");
  const data = await eligibleSettlementData(route, chain, args),
    to = assetEndpoint(route, chain);
  const { gas, price, fee } = await estimateOperatorFee(chain, signer, to, data);
  return {
    transaction: {
      from: route.operator,
      to,
      data,
      chainId: toHex(chain),
      value: "0x0" as const,
      gas: toHex(gas),
      gasPrice: toHex(price),
    },
    feeWei: fee.toString(),
  };
}
export type WalletSettlementQuote = Awaited<ReturnType<typeof quoteWalletSettlement>>;

const oppositeChain = (chain: LocalDomain) => (chain === 31337 ? 31338 : 31337);
export function assetRequestId(
  route: AssetRoute,
  chain: AssetChain,
  owner: Address,
  kind: number,
  recipient: Address,
  nonce: Hex,
  cipher: Hex,
  publicAmount: bigint,
) {
  return computeAssetRequestId(route.assets, chain, owner, kind, recipient, nonce, cipher, publicAmount);
}

export function assetOperator(chain: LocalDomain, route: Pick<LocalRoute, "operator">) {
  const network = getProtocolNetworks().find((item) => item.local && item.id === chain);
  if (!network) throw new Error("Local test domains are disabled.");
  return createWalletClient({
    account: route.operator,
    transport: http(network.rpc, { timeout: 3500, retryCount: 0 }),
  });
}

export async function verifiedAssetRoute(expectedChain?: number): Promise<AssetRoute> {
  const selected = selectedPublicAssetChain();
  if (selected !== null) {
    if (expectedChain !== undefined && selected !== expectedChain)
      throw new Error("Switch to the configured Robinhood asset network.");
    const manifest = await currentRobinhoodManifest(selected);
    return {
      sourceChain: selected,
      destinationChain: selected,
      source: manifest.endpoint,
      destination: zeroAddress,
      operator: manifest.operator,
      sourceTx: manifest.deploymentTx,
      destinationTx: zeroHash,
      sourceGenesis: manifest.genesisHash,
      destinationGenesis: manifest.genesisHash,
      sourceBlock: manifest.deploymentBlockHash,
      destinationBlock: manifest.deploymentBlockHash,
      assets: {
        token: manifest.token,
        canonical: manifest.endpoint,
        satellite: zeroAddress,
        tokenTx: manifest.deploymentTx,
        canonicalTx: manifest.deploymentTx,
        satelliteTx: zeroHash,
      },
    };
  }
  if (expectedChain !== undefined && expectedChain !== 31337 && expectedChain !== 31338)
    throw new Error("Select a configured asset network.");
  const route = (await verifiedRoute()) as AssetRoute;
  const fields = route.assets;
  if (
    !fields ||
    ![fields.token, fields.canonical, fields.satellite].every((a) => typeof a === "string" && isAddress(a)) ||
    ![fields.tokenTx, fields.canonicalTx, fields.satelliteTx].every((h) => typeof h === "string" && isHash(h))
  ) {
    throw new Error("Install the confidential asset endpoints on the verified local route.");
  }
  async function deployment(chain: LocalDomain, address: Address, tx: Hex, runtime: string) {
    const client = localClient(chain);
    const [code, receipt] = await Promise.all([
      client.getCode({ address }),
      client.getTransactionReceipt({ hash: tx }),
    ]);
    if (
      code !== runtime ||
      receipt.status !== "success" ||
      !receipt.contractAddress ||
      !isAddressEqual(receipt.contractAddress, address) ||
      (await client.getBlock({ blockNumber: receipt.blockNumber })).hash !== receipt.blockHash
    ) {
      throw new Error("The local asset deployment does not match its manifest.");
    }
  }
  async function verifyEndpoint(chain: LocalDomain, tx: Hex) {
    const remote = oppositeChain(chain);
    const client = localClient(chain);
    const address = assetEndpoint(route, chain);
    const read = <K extends "operator" | "peer" | "peerChain" | "canonicalToken">(functionName: K) =>
      client.readContract({ address, abi: assetAbi, functionName });
    const [, operator, peer, peerChain, token, accounts] = await Promise.all([
      deployment(chain, address, tx, artifacts.ConfidentialAssetEndpoint.runtime),
      read("operator"),
      read("peer"),
      read("peerChain"),
      read("canonicalToken"),
      assetOperator(chain, route).getAddresses(),
    ]);
    if (
      !isAddressEqual(operator, route.operator) ||
      !accounts.some((a) => isAddressEqual(a, operator)) ||
      !isAddressEqual(peer, assetEndpoint(route, remote)) ||
      peerChain !== BigInt(remote) ||
      !isAddressEqual(token, fields.token)
    ) {
      throw new Error("The local asset endpoint configuration has changed.");
    }
  }
  await Promise.all([
    deployment(31337, fields.token, fields.tokenTx, artifacts.MockUSDC.runtime),
    verifyEndpoint(31337, fields.canonicalTx),
    verifyEndpoint(31338, fields.satelliteTx),
  ]);
  return route;
}

const blocks = {
  Requested: "requestedAt",
  Settled: "settledAt",
  BridgeReceived: "receivedAt",
  Cancelled: "cancelledAt",
} as const;
export async function assetEventTx(
  route: AssetRoute,
  chain: AssetChain,
  id: Hex,
  event: keyof typeof blocks,
): Promise<Hex | null> {
  const client = assetClient(chain);
  const address = assetEndpoint(route, chain);
  const final = isRobinhoodChain(chain) ? await client.getBlock({ blockTag: "finalized" }) : null;
  if (final && final.number === null) throw new Error("Robinhood finalized state unavailable.");
  const block = await client.readContract({
    address,
    abi: assetAbi,
    functionName: blocks[event],
    ...(final?.number != null ? { blockNumber: final.number } : {}),
    args: [id],
  });
  if (!block) return null;
  const topic = toEventSelector(getAbiItem({ abi: assetAbi, name: event }));
  const logs = (await client.getLogs({ address, fromBlock: block, toBlock: block })).filter(
    (log) => log.topics[0] === topic && log.topics[1] === id,
  );
  if (logs.length !== 1 || logs[0].removed) throw new Error("The asset event could not be verified.");
  const log = logs[0];
  const [receipt, canonicalBlock] = await Promise.all([
    client.getTransactionReceipt({ hash: log.transactionHash }),
    client.getBlock({ blockNumber: block }),
  ]);
  if (
    receipt.status !== "success" ||
    receipt.blockHash !== log.blockHash ||
    canonicalBlock.hash !== log.blockHash ||
    !receipt.to ||
    !isAddressEqual(receipt.to, address)
  )
    throw new Error("Asset confirmation is no longer canonical.");
  return log.transactionHash;
}
