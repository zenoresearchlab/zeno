import {
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  stringToHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import type { AssetChain } from "./types";

type Endpoints = { token: Address; canonical: Address; satellite: Address | null };
const domain = keccak256(stringToHex("zeno:confidential-asset:v1"));

export function assetChainProfile(chain: number) {
  switch (chain) {
    case 31337:
      return { chain, canonicalChain: 31337, bridgeChain: 31338 } as const;
    case 31338:
      return { chain, canonicalChain: 31337, bridgeChain: 31337 } as const;
    case 4663:
    case 46630:
      return { chain, canonicalChain: chain, bridgeChain: null } as const;
    default:
      return null;
  }
}

/** Mirrors ConfidentialAssetEndpoint's request hash for wallet previews and relay verification. */
export function computeAssetRequestId(
  assets: Endpoints,
  chain: AssetChain,
  owner: Address,
  kind: number,
  recipient: Address,
  nonce: Hex,
  cipher: Hex,
  publicAmount: bigint,
) {
  const profile = assetChainProfile(chain);
  if (!profile) throw new Error("Unsupported asset network.");
  const canonical = profile.canonicalChain === chain;
  const endpoint = canonical ? assets.canonical : assets.satellite;
  const peerEndpoint =
    profile.bridgeChain === null ? zeroAddress : canonical ? assets.satellite : assets.canonical;
  if (!endpoint || !peerEndpoint) throw new Error("The asset endpoints are incomplete.");
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "bytes32,uint256,address,uint256,address,address,address,uint8,address,bytes32,bytes32,uint256",
      ),
      [
        domain,
        BigInt(chain),
        endpoint,
        BigInt(profile.bridgeChain ?? 0),
        peerEndpoint,
        assets.token,
        owner,
        kind,
        recipient,
        nonce,
        cipher,
        publicAmount,
      ],
    ),
  );
}
