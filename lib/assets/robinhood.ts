import { readFile, open } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient,
  defineChain,
  http,
  isAddress,
  isAddressEqual,
  isHash,
  parseAbi,
  parseEventLogs,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { networks } from "../dashboard/network";
import { selectedPublicAssetChain } from "./network-mode";
export { selectedAssetNetwork, selectedPublicAssetChain } from "./network-mode";

export type RobinhoodChain = 4663 | 46630;
export const isRobinhoodChain = (chain: number): chain is RobinhoodChain => chain === 4663 || chain === 46630;
export const robinhoodGenesis: Record<RobinhoodChain, Hex> = {
  4663: "0xaad15f3d702aaea00caf3e9bb56395efe9127bc3b31b24921abf1eee3409305c",
  46630: "0x829a42e6d68c872aafcef3abb2123fe371138fc415dd8b44381bbbf23049dd32",
};

export function robinhoodNetwork(chain: RobinhoodChain) {
  const source = chain === 4663 ? networks.mainnet : networks.testnet;
  return defineChain({
    id: chain,
    name: source.name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [source.rpc] } },
    blockExplorers: { default: { name: "Blockscout", url: source.explorer } },
    testnet: chain === 46630,
  });
}
function robinhoodRpcUrl(chain: RobinhoodChain) {
  const override = chain === 4663 ? process.env.ZENO_ROBINHOOD_MAINNET_RPC_URL : process.env.ZENO_ROBINHOOD_TESTNET_RPC_URL;
  return override || process.env.ZENO_ROBINHOOD_RPC_URL || robinhoodNetwork(chain).rpcUrls.default.http[0];
}
export function robinhoodClient(chain: RobinhoodChain) {
  const endpoint = robinhoodRpcUrl(chain);
  const url = new URL(endpoint);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname))
  )
    throw new Error("Use an HTTPS provider or an explicit loopback RPC for rehearsal.");
  return createPublicClient({ transport: http(endpoint, { timeout: 12000, retryCount: 0 }), cacheTime: 0 });
}
export function robinhoodManifestPath(chain: RobinhoodChain) {
  const path = process.env.ZENO_ROBINHOOD_ASSET_MANIFEST || `.zeno/robinhood-assets-${chain}.json`;
  return resolve(/* turbopackIgnore: true */ path);
}
export type RobinhoodManifest = {
  version: 1;
  chainId: RobinhoodChain;
  genesisHash: Hex;
  deploymentTx: Hex;
  deploymentBlockHash: Hex;
  factory: Address;
  token: Address;
  endpoint: Address;
  operator: Address;
};

const factoryAbi = parseAbi([
  "function token() view returns (address)",
  "function endpoint() view returns (address)",
  "function operator() view returns (address)",
  "event Installed(address indexed token,address indexed endpoint,address indexed operator)",
]);
const settingsAbi = parseAbi([
  "function canonicalToken() view returns (address)",
  "function canonicalChain() view returns (uint256)",
  "function peerChain() view returns (uint256)",
  "function peer() view returns (address)",
  "function operator() view returns (address)",
  "function decimals() view returns (uint8)",
  "function maxBacking() view returns (uint256)",
]);
function manifestValue(value: unknown, chain: RobinhoodChain): RobinhoodManifest {
  if (typeof value !== "object" || !value) throw new Error("Invalid Robinhood asset manifest.");
  const m = value as RobinhoodManifest;
  if (
    m.version !== 1 ||
    m.chainId !== chain ||
    m.genesisHash !== robinhoodGenesis[chain] ||
    ![m.deploymentTx, m.deploymentBlockHash].every((h) => typeof h === "string" && isHash(h)) ||
    ![m.factory, m.endpoint, m.token, m.operator].every(
      (a) => typeof a === "string" && isAddress(a) && !isAddressEqual(a, zeroAddress),
    ) ||
    new Set([m.factory, m.endpoint, m.token].map((a) => a.toLowerCase())).size !== 3
  )
    throw new Error("Robinhood asset manifest is incomplete or targets a different network.");
  return m;
}

export async function verifyRobinhoodManifest(
  value: unknown,
  chain: RobinhoodChain,
  client: PublicClient = robinhoodClient(chain),
) {
  const m = manifestValue(value, chain);
  const artifacts = (await import("../contracts/robinhood-asset-artifacts.json")).default;
  const [chainId, genesis, finalized, receipt] = await Promise.all([
    client.getChainId(),
    client.getBlock({ blockNumber: BigInt(0) }),
    client.getBlock({ blockTag: "finalized" }),
    client.getTransactionReceipt({ hash: m.deploymentTx }),
  ]);
  if (
    chainId !== chain ||
    genesis.hash !== robinhoodGenesis[chain] ||
    finalized.number === null ||
    receipt.status !== "success" ||
    receipt.blockNumber > finalized.number ||
    receipt.blockHash !== m.deploymentBlockHash ||
    receipt.to !== null ||
    !receipt.contractAddress ||
    !isAddressEqual(receipt.contractAddress, m.factory)
  )
    throw new Error("Waiting for the matching finalized Robinhood installer receipt.");
  const logs = parseEventLogs({
    abi: factoryAbi,
    eventName: "Installed",
    logs: receipt.logs.filter((l) => isAddressEqual(l.address, m.factory)),
    strict: true,
  });
  if (
    logs.length !== 1 ||
    !isAddressEqual(logs[0].args.token, m.token) ||
    !isAddressEqual(logs[0].args.endpoint, m.endpoint) ||
    !isAddressEqual(logs[0].args.operator, m.operator)
  )
    throw new Error("Installer receipt does not bind these asset contracts.");
  const blockNumber = finalized.number;
  const factory = { abi: factoryAbi, address: m.factory, blockNumber } as const;
  const endpoint = { abi: settingsAbi, address: m.endpoint, blockNumber } as const;
  const [
    included,
    factoryCode,
    tokenCode,
    endpointCode,
    token,
    installed,
    operator,
    canonical,
    underlying,
    peerId,
    peer,
    controller,
    decimals,
    cap,
  ] = await Promise.all([
    client.getBlock({ blockNumber: receipt.blockNumber }),
    client.getCode({ address: m.factory, blockNumber }),
    client.getCode({ address: m.token, blockNumber }),
    client.getCode({ address: m.endpoint, blockNumber }),
    client.readContract({ ...factory, functionName: "token" }),
    client.readContract({ ...factory, functionName: "endpoint" }),
    client.readContract({ ...factory, functionName: "operator" }),
    client.readContract({ ...endpoint, functionName: "canonicalChain" }),
    client.readContract({ ...endpoint, functionName: "canonicalToken" }),
    client.readContract({ ...endpoint, functionName: "peerChain" }),
    client.readContract({ ...endpoint, functionName: "peer" }),
    client.readContract({ ...endpoint, functionName: "operator" }),
    client.readContract({ address: m.token, abi: settingsAbi, functionName: "decimals", blockNumber }),
    client.readContract({ ...endpoint, functionName: "maxBacking" }),
  ]);
  if (
    included.hash !== receipt.blockHash ||
    factoryCode !== artifacts.RobinhoodAssetDeployment.runtime ||
    tokenCode !== artifacts.RobinhoodMockUSDC.runtime ||
    endpointCode !== artifacts.RobinhoodAssetEndpoint.runtime ||
    !isAddressEqual(token, m.token) ||
    !isAddressEqual(installed, m.endpoint) ||
    !isAddressEqual(operator, m.operator) ||
    canonical !== BigInt(chain) ||
    !isAddressEqual(underlying, m.token) ||
    peerId !== BigInt(0) ||
    !isAddressEqual(peer, zeroAddress) ||
    !isAddressEqual(controller, m.operator) ||
    decimals !== 6 ||
    cap !== BigInt("10000000000")
  )
    throw new Error("The finalized Robinhood asset contracts do not match their pinned deployment.");
  return m;
}

// Cache only successful finality-bound checks. Replacing the manifest or server
// provider revalidates immediately. Nothing private is returned to the browser.
let verified: { identity: string; expires: number; result: Promise<RobinhoodManifest> } | undefined;
export async function currentRobinhoodManifest(chain: RobinhoodChain) {
  let raw = process.env.ZENO_ROBINHOOD_ASSET_MANIFEST_JSON;
  if (raw === undefined) {
    const path = robinhoodManifestPath(chain);
    try {
      raw = await readFile(/* turbopackIgnore: true */ path, "utf8");
    } catch {
      throw new Error("No Robinhood asset deployment manifest is installed for this network.");
    }
  } else if (process.env.ZENO_ROBINHOOD_ASSET_MANIFEST) {
    throw new Error("Select one Robinhood asset manifest source.");
  }
  const identity = JSON.stringify([chain, raw, robinhoodRpcUrl(chain)]);
  if (verified?.identity === identity && Date.now() < verified.expires) return verified.result;
  let manifest: unknown;
  try { manifest = JSON.parse(raw); }
  catch { throw new Error("The Robinhood asset manifest must contain valid JSON."); }
  const result = verifyRobinhoodManifest(manifest, chain);
  verified = { identity, expires: Date.now() + 15000, result };
  try {
    return await result;
  } catch (error) {
    if (verified?.result === result) verified = undefined;
    throw error;
  }
}

export function getPublicOperatorAccess(chain: number, owner: Address) {
  if (!isRobinhoodChain(chain)) return chain === 31337 || chain === 31338;
  if (selectedPublicAssetChain() !== chain) return false;
  const list = (process.env.ZENO_ASSET_ALLOWED_WALLETS || "").split(",").map((a) => a.trim());
  if (list.length === 1 && list[0] === "*") return isAddress(owner) && !isAddressEqual(owner, zeroAddress);
  return (
    list.length > 0 &&
    list.every((a) => isAddress(a) && !isAddressEqual(a, zeroAddress)) &&
    list.some((a) => isAddressEqual(a as Address, owner))
  );
}
export function publicOperatorMode(): "file" | "wallet" {
  const mode = process.env.ZENO_ASSET_OPERATOR_MODE ?? "file";
  if (mode !== "file" && mode !== "wallet") throw new Error("Unknown Robinhood operator signing mode.");
  return mode;
}
function gasBudget(value: string | undefined) {
  if (!value || !/^[1-9][0-9]{0,18}$/.test(value) || BigInt(value) > BigInt("9223372036854775807"))
    throw new Error("Set positive operator gas budgets in wei.");
  return BigInt(value);
}
export function operatorTransactionBudget() {
  return gasBudget(process.env.ZENO_ASSET_OPERATOR_TX_BUDGET_WEI);
}
export function operatorBudgets() {
  const transaction = operatorTransactionBudget(),
    day = gasBudget(process.env.ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI);
  if (day < transaction) throw new Error("Operator daily budget must cover one transaction.");
  return { transaction, day };
}
export async function publicOperatorAccount(operator: Address) {
  if (publicOperatorMode() !== "file") throw new Error("The operator confirms settlements in its wallet.");
  const path = process.env.ZENO_ASSET_OPERATOR_KEY_FILE;
  if (!path) throw new Error("The Robinhood settlement signer is not configured.");
  const keyFile = await open(/* turbopackIgnore: true */ path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await keyFile.stat();
    if (
      !stat.isFile() ||
      (stat.mode & 0o077) !== 0 ||
      stat.size > 160 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw new Error("Protect the operator signing file with owner-only permissions.");
    const key = (await keyFile.readFile("utf8")).trim();
    if (!/^0x[\da-f]{64}$/i.test(key)) throw new Error("Invalid operator signing file.");
    let account;
    try {
      account = privateKeyToAccount(key as Hex);
    } catch {
      throw new Error("Invalid operator signing file.");
    }
    if (!isAddressEqual(account.address, operator))
      throw new Error("The signing account does not match the pinned operator.");
    return account;
  } finally {
    await keyFile.close();
  }
}
export async function publicSettlementReady(chain: number, operator: Address) {
  if (!isRobinhoodChain(chain)) return chain === 31337 || chain === 31338;
  if (selectedPublicAssetChain() !== chain) return false;
  try {
    const file = publicOperatorMode() === "file";
    const limit = file ? operatorBudgets().transaction : operatorTransactionBudget();
    const client = robinhoodClient(chain);
    const [, balance, price] = await Promise.all([
      file ? publicOperatorAccount(operator) : null,
      client.getBalance({ address: operator }),
      client.getGasPrice(),
    ]);
    const minimumFee = BigInt(21000) * price;
    return price > BigInt(0) && balance >= minimumFee && limit >= minimumFee;
  } catch {
    return false;
  }
}
