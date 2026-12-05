import { getAddress, isHash, keccak256, parseAbi, zeroAddress, type PublicClient } from "viem";
import { robinhoodGenesis } from "../assets/robinhood";
import { networks } from "../dashboard/network";
import { mainnetUsdg, implementationSlot } from "./constants";
export { mainnetUsdg } from "./constants";

// Both the issuer and the network list this token. The OFT adapter has a separate address.
// https://docs.paxos.com/guides/stablecoin/usdg/mainnet
// https://docs.robinhood.com/chain/contracts/
const chainId = networks.mainnet.id;
const abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function paused() view returns (bool)",
]);

export class IdentityError extends Error {}

export async function inspectMainnetUsdg(client: PublicClient) {
  if (await client.getChainId() !== chainId) throw new IdentityError("Wrong EVM chain ID.");
  const genesis = await client.getBlock({ blockNumber: BigInt(0) });
  if (genesis.hash !== robinhoodGenesis[chainId]) throw new IdentityError("Wrong Robinhood Mainnet genesis.");
  const block = await client.getBlock({ blockTag: "finalized" });
  if (block.number === null || !block.hash || !isHash(block.hash)) throw new IdentityError("Incomplete finalized block.");

  const atCheckpoint = { blockHash: block.hash, requireCanonical: true } as const;
  const atBlock = { address: mainnetUsdg, ...atCheckpoint };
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
    chainId, token: mainnetUsdg, symbol, decimals, paused, blockNumber: block.number.toString(), blockHash: block.hash,
    proxyCodeHash: keccak256(code), implementation, implementationCodeHash: keccak256(implementationCode),
    scope: "Issuer token observation only. No ZENO vault or deposit authorization is verified.",
  };
}
