// Inspect the public LayerZero testnet endpoints without a wallet or a ZENO deployment.
// Addresses, EIDs and chain IDs are pinned from https://metadata.layerzero-api.com/v1/metadata
// using the "robinhood-testnet" and "sepolia-testnet" version-2 deployment records.
import { createPublicClient, http, isAddressEqual, keccak256, parseAbi, zeroAddress } from "viem";

const networks = [
  {
    name: "Robinhood Testnet",
    chainId: 46630,
    eid: 40451,
    endpoint: "0x3acaaf60502791d199a5a5f0b173d78229ebfe32",
    rpcs: ["https://rpc.testnet.chain.robinhood.com"],
  },
  {
    name: "Ethereum Sepolia",
    chainId: 11155111,
    eid: 40161,
    endpoint: "0x6edce65403992e310a62460808c4b910d972f10f",
    rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"],
  },
];

// isSupportedEid only checks that both default library addresses are nonzero.
// https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/MessageLibManager.sol
const endpointAbi = parseAbi([
  "function eid() view returns (uint32)",
  "function isSupportedEid(uint32 remote) view returns (bool)",
  "function defaultSendLibrary(uint32 remote) view returns (address)",
  "function defaultReceiveLibrary(uint32 remote) view returns (address)",
  "function blockedLibrary() view returns (address)",
]);

function describeFailure(error) {
  const summary = error?.shortMessage ?? error?.message ?? "RPC inspection failed.";
  const detail = error?.details ?? error?.cause?.code;
  return detail ? `${summary} (${String(detail).slice(0, 200)})` : String(summary);
}

async function inspectEndpoint(network, remote, rpc, evidence, fetchFn) {
  const client = createPublicClient({
    transport: http(rpc, {
      fetchFn, timeout: 15_000, retryCount: 2,
      methods: { include: ["eth_chainId", "eth_getBlockByNumber", "eth_getCode", "eth_call"] },
    }),
    ccipRead: false,
  });
  const chainId = await client.getChainId();
  evidence.chainId = chainId;
  if (chainId !== network.chainId) throw new Error(`Expected chain ${network.chainId}, received ${chainId}.`);
  const block = await client.getBlock({ blockTag: "finalized" });
  if (block.number === null || !/^0x[\da-f]{64}$/i.test(block.hash ?? "")) {
    throw new Error("RPC returned an incomplete finalized block.");
  }
  evidence.finalizedBlock = block.number.toString();
  evidence.finalizedHash = block.hash;
  const atBlock = { blockNumber: block.number };
  const code = await client.getCode({ address: network.endpoint, ...atBlock });
  if (!code || code === "0x") throw new Error("The pinned endpoint has no finalized bytecode.");
  evidence.endpointCodeHash = keccak256(code);

  const read = async (functionName, args = []) => {
    try {
      return await client.readContract({ address: network.endpoint, abi: endpointAbi, functionName, args, ...atBlock });
    } catch (error) {
      throw new Error(`${functionName} read failed. ${describeFailure(error)}`);
    }
  };
  const [eid, supported] = await Promise.all([read("eid"), read("isSupportedEid", [remote.eid])]);
  Object.assign(evidence, { eid, isSupportedEid: supported });
  if (eid !== network.eid) throw new Error(`Expected endpoint EID ${network.eid}, received ${eid}.`);
  const [send, receive, blocked] = await Promise.all([
    read("defaultSendLibrary", [remote.eid]), read("defaultReceiveLibrary", [remote.eid]), read("blockedLibrary"),
  ]);
  if (isAddressEqual(blocked, zeroAddress)) throw new Error("Endpoint returned an invalid blocked library.");

  async function library(address) {
    if (isAddressEqual(address, zeroAddress)) return { address, status: "unset" };
    if (isAddressEqual(address, blocked)) return { address, status: "blocked" };
    const bytes = await client.getCode({ address, ...atBlock });
    return { address, status: bytes && bytes !== "0x" ? "deployed" : "no bytecode" };
  }
  const [sendLibrary, receiveLibrary, checkpoint] = await Promise.all([
    library(send), library(receive), client.getBlock(atBlock),
  ]);
  if (block.hash !== checkpoint.hash) throw new Error("Finalized checkpoint changed during inspection.");
  Object.assign(evidence, {
    defaultSendLibrary: sendLibrary, defaultReceiveLibrary: receiveLibrary,
    defaultsPresent: supported && sendLibrary.status === "deployed" && receiveLibrary.status === "deployed",
  });
}

async function inspectDirection(network, remote, fetchFn) {
  const attempts = [];
  for (const rpc of network.rpcs) {
    const evidence = { rpc, remoteEid: remote.eid, endpoint: network.endpoint };
    try {
      await inspectEndpoint(network, remote, rpc, evidence, fetchFn);
      return { network: network.name, ...evidence };
    } catch (error) {
      attempts.push({ ...evidence, error: describeFailure(error) });
    }
  }
  return { network: network.name, attempts };
}

export async function inspectPublicBridge(fetchFn = fetch) {
  const [robinhood, sepolia] = networks;
  const directions = await Promise.all([
    inspectDirection(robinhood, sepolia, fetchFn), inspectDirection(sepolia, robinhood, fetchFn),
  ]);
  const missing = directions.some(direction => direction.defaultsPresent === false);
  const complete = directions.every(direction => direction.defaultsPresent !== undefined);
  return {
    observedAt: new Date().toISOString(),
    endpointRegistry: "https://metadata.layerzero-api.com/v1/metadata",
    directions,
    bothEndpointsHaveDeployedUnblockedDefaults: missing || complete ? !missing : null,
    zenoPublicAssetTransfer: "Unavailable",
    reason: "The single-chain Robinhood asset endpoint rejects Bridge. ZENO has no verified public peer deployment or application-specific DVN, executor and delivery configuration for this route.",
  };
}

if (import.meta.main) {
  const report = await inspectPublicBridge();
  console.log(JSON.stringify(report, null, 2));
  if (report.bothEndpointsHaveDeployedUnblockedDefaults !== true) process.exitCode = 1;
}
