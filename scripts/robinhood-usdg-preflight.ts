import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isHash, keccak256, parseAbi, zeroAddress, type PublicClient } from "viem";
import { robinhoodClient, robinhoodGenesis } from "../lib/assets/robinhood";
import { networks } from "../lib/dashboard/network";

// Both the issuer and the network list this token. The OFT adapter has a separate address.
// https://docs.paxos.com/guides/stablecoin/usdg/mainnet
// https://docs.robinhood.com/chain/contracts/
const chainId = networks.mainnet.id;
const token = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function paused() view returns (bool)",
]);

class IdentityError extends Error {}

export async function inspectMainnetUsdg(client: PublicClient) {
  if (await client.getChainId() !== chainId) throw new IdentityError("Wrong EVM chain ID.");
  const genesis = await client.getBlock({ blockNumber: BigInt(0) });
  if (genesis.hash !== robinhoodGenesis[chainId]) throw new IdentityError("Wrong Robinhood Mainnet genesis.");
  const block = await client.getBlock({ blockTag: "finalized" });
  if (block.number === null || !block.hash || !isHash(block.hash)) throw new IdentityError("Incomplete finalized block.");

  const atCheckpoint = { blockHash: block.hash, requireCanonical: true } as const;
  const atBlock = { address: token, ...atCheckpoint };
  const contract = { ...atBlock, abi };
  const [code, slot, symbol, decimals, paused] = await Promise.all([
    client.getCode(atBlock),
    client.getStorageAt({ ...atBlock, slot: implementationSlot }),
    client.readContract({ ...contract, functionName: "symbol" }),
    client.readContract({ ...contract, functionName: "decimals" }),
    client.readContract({ ...contract, functionName: "paused" }),
  ]);
  if (!code || code === "0x") throw new IdentityError("No USDG proxy code at the finalized block.");
  if (!slot || !/^0x0{24}[a-f\d]{40}$/i.test(slot)) throw new IdentityError("Invalid proxy implementation slot.");
  const implementation = getAddress("0x" + slot.slice(-40));
  if (implementation === zeroAddress) throw new IdentityError("Missing proxy implementation address.");
  const implementationCode = await client.getCode({ address: implementation, ...atCheckpoint });
  if (!implementationCode || implementationCode === "0x") throw new IdentityError("No code at the proxy implementation.");
  if (symbol !== "USDG" || decimals !== 6) throw new IdentityError("Unexpected USDG metadata.");
  const checkpoint = await client.getBlock({ blockNumber: block.number });
  if (checkpoint.hash !== block.hash) throw new IdentityError("Finalized checkpoint changed during verification.");

  return {
    chainId, token, symbol, decimals, paused, blockNumber: block.number.toString(), blockHash: block.hash,
    proxyCodeHash: keccak256(code), implementation, implementationCodeHash: keccak256(implementationCode),
    scope: "Issuer token observation only. No ZENO vault or deposit authorization is verified.",
  };
}

async function main() {
  const observation = await inspectMainnetUsdg(robinhoodClient(chainId));
  console.log(JSON.stringify(observation, null, 2));
  if (observation.paused) {
    console.error("USDG transfers are paused at this checkpoint.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Provider errors may contain credentials or raw request parameters.
    const detail = error instanceof IdentityError ? error.message : "Check the RPC configuration and finalized archive state.";
    console.error("USDG preflight inconclusive.", detail);
    process.exitCode = 1;
  });
}
