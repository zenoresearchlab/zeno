import {
  encodeAbiParameters, encodeDeployData, getAddress, hashDomain,
  isAddress, isAddressEqual, isHash, keccak256, parseAbi, parseAbiParameters, zeroAddress, zeroHash,
  type Abi, type Address, type Hex, type PublicClient,
} from "viem";
import { robinhoodClient } from "../assets/robinhood";
import vaultArtifact from "../contracts/robinhood-usdg-vault.json";
import { IdentityError, inspectMainnetUsdg, mainnetUsdg } from "./issuer";

export type UsdgDeployment = { available: false; reason: string } | {
  available: true;
  chainId: 4663;
  token: Address;
  vault: Address;
  verifier: Address;
  vaultCodeHash: Hex;
  verifierCodeHash: Hex;
  proxyCodeHash: Hex;
  implementation: Address;
  implementationCodeHash: Hex;
  artifactManifestSha256: string;
  domain: Hex;
  paused: boolean;
  issuerPaused: boolean;
  blockNumber: string;
  blockHash: Hex;
};

const getters = parseAbi([
  "function CHAIN_ID() view returns (uint256)",
  "function USDG() view returns (address)",
  "function verifier() view returns (address)",
  "function verifierCodeHash() view returns (bytes32)",
  "function guardian() view returns (address)",
  "function exposureCap() view returns (uint256)",
  "function domainSeparator() view returns (bytes32)",
  "function paused() view returns (bool)",
]);
const domainTypes = { EIP712Domain: [
  { name: "name", type: "string" }, { name: "version", type: "string" },
  { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }, { name: "salt", type: "bytes32" },
] } as const;

class DeploymentError extends Error {}

function deploymentPins(env: NodeJS.ProcessEnv) {
  function required(name: string) {
    const value = env[name];
    if (!value) throw new DeploymentError("The USDG vault deployment has not been configured.");
    return value;
  }
  function hash(name: string) {
    const value = required(name).toLowerCase();
    if (!isHash(value) || value === zeroHash) throw new DeploymentError("The USDG deployment hash is invalid.");
    return value;
  }
  function address(name: string) {
    const value = required(name);
    if (!isAddress(value)) throw new DeploymentError("The USDG deployment address is invalid.");
    return getAddress(value);
  }
  const vault = address("ZENO_USDG_VAULT_ADDRESS"), verifier = address("ZENO_USDG_VERIFIER_ADDRESS");
  const implementation = address("ZENO_USDG_ISSUER_IMPLEMENTATION");
  if (new Set([vault, verifier, implementation, mainnetUsdg, zeroAddress]).size !== 5)
    throw new DeploymentError("Each USDG deployment role must have a distinct, nonzero contract address.");
  const artifactManifestSha256 = required("ZENO_USDG_ARTIFACT_MANIFEST_SHA256");
  if (!/^[a-f0-9]{64}$/.test(artifactManifestSha256) || artifactManifestSha256 === zeroHash.slice(2))
    throw new DeploymentError("The USDG proof artifact manifest digest is invalid.");
  return {
    vault, verifier, implementation, artifactManifestSha256,
    vaultCodeHash: hash("ZENO_USDG_VAULT_CODE_HASH"), verifierCodeHash: hash("ZENO_USDG_VERIFIER_CODE_HASH"),
    deploymentTx: hash("ZENO_USDG_VAULT_DEPLOYMENT_TX"), implementationCodeHash: hash("ZENO_USDG_ISSUER_IMPLEMENTATION_CODE_HASH"),
    proxyCodeHash: hash("ZENO_USDG_ISSUER_PROXY_CODE_HASH"),
  };
}

async function verifyDeployment(pins: ReturnType<typeof deploymentPins>, client: PublicClient): Promise<UsdgDeployment> {
  const issuer = await inspectMainnetUsdg(client);
  if (!isAddressEqual(issuer.implementation, pins.implementation) ||
      issuer.implementationCodeHash !== pins.implementationCodeHash || issuer.proxyCodeHash !== pins.proxyCodeHash)
    throw new DeploymentError("The USDG issuer contracts differ from the reviewed release. Vault actions are unavailable.");
  const { vault, verifier, vaultCodeHash, verifierCodeHash, deploymentTx } = pins;
  const checkpoint = { blockHash: issuer.blockHash, requireCanonical: true } as const;
  const contract = { address: vault, abi: getters, ...checkpoint } as const;
  const [tx, receipt, vaultCode, verifierCode, chain, token, adapter, pinnedHash, guardian, cap, domain, paused] =
    await Promise.all([
      client.getTransaction({ hash: deploymentTx }),
      client.getTransactionReceipt({ hash: deploymentTx }),
      client.getCode({ address: vault, ...checkpoint }),
      client.getCode({ address: verifier, ...checkpoint }),
      client.readContract({ ...contract, functionName: "CHAIN_ID" }),
      client.readContract({ ...contract, functionName: "USDG" }),
      client.readContract({ ...contract, functionName: "verifier" }),
      client.readContract({ ...contract, functionName: "verifierCodeHash" }),
      client.readContract({ ...contract, functionName: "guardian" }),
      client.readContract({ ...contract, functionName: "exposureCap" }),
      client.readContract({ ...contract, functionName: "domainSeparator" }),
      client.readContract({ ...contract, functionName: "paused" }),
    ]);
  if (receipt.status !== "success" || receipt.to !== null || tx.to !== null || !receipt.contractAddress ||
      !isAddressEqual(receipt.contractAddress, vault) || receipt.blockNumber > BigInt(issuer.blockNumber) ||
      tx.hash !== deploymentTx || receipt.transactionHash !== deploymentTx || tx.blockHash !== receipt.blockHash ||
      tx.blockNumber !== receipt.blockNumber)
    throw new DeploymentError("The USDG vault creation transaction has not been confirmed on the finalized chain.");
  if (!vaultCode || vaultCode === "0x" || keccak256(vaultCode) !== vaultCodeHash ||
      !verifierCode || verifierCode === "0x" || keccak256(verifierCode) !== verifierCodeHash ||
      pinnedHash !== verifierCodeHash || !isAddressEqual(adapter, verifier) ||
      chain !== BigInt(4663) || !isAddressEqual(token, mainnetUsdg) ||
      isAddressEqual(guardian, zeroAddress) || isAddressEqual(guardian, vault) || cap <= BigInt(0))
    throw new DeploymentError("The USDG vault or verifier differs from its deployment pins.");

  // The vault runtime contains constructor immutables. Match the reviewed compiler's
  // complete creation input as well as both finalized runtime hashes.
  const artifact = vaultArtifact.RobinhoodUsdGVerificationVault;
  const input = encodeDeployData({
    abi: artifact.abi as Abi, bytecode: artifact.bytecode as Hex, args: [verifier, verifierCodeHash, guardian, cap],
  });
  const salt = keccak256(encodeAbiParameters(parseAbiParameters("address,address,bytes32,uint256"),
    [mainnetUsdg, verifier, verifierCodeHash, cap]));
  const typedDomain = { name: "ZENO Robinhood USDG Vault", version: "1", chainId: BigInt(4663), verifyingContract: vault, salt };
  if (tx.input.toLowerCase() !== input.toLowerCase() ||
      domain !== hashDomain({ domain: typedDomain, types: domainTypes }))
    throw new DeploymentError("The USDG vault constructor or proof domain differs from the reviewed artifact.");

  const [included, finalCheckpoint] = await Promise.all([
    client.getBlock({ blockNumber: receipt.blockNumber }),
    client.getBlock({ blockNumber: BigInt(issuer.blockNumber) }),
  ]);
  if (included.hash !== receipt.blockHash || finalCheckpoint.hash !== issuer.blockHash)
    throw new DeploymentError("The finalized USDG vault checkpoint changed during verification.");
  return {
    available: true, chainId: 4663, token: mainnetUsdg, vault, verifier, vaultCodeHash, verifierCodeHash,
    implementation: issuer.implementation, implementationCodeHash: issuer.implementationCodeHash,
    artifactManifestSha256: pins.artifactManifestSha256,
    proxyCodeHash: issuer.proxyCodeHash, domain, paused, issuerPaused: issuer.paused,
    blockHash: issuer.blockHash, blockNumber: issuer.blockNumber,
  };
}

export async function resolveUsdgDeployment(
  env: NodeJS.ProcessEnv = process.env, createClient: () => PublicClient = () => robinhoodClient(4663),
): Promise<UsdgDeployment> {
  try {
    const pins = deploymentPins(env);
    return await verifyDeployment(pins, createClient());
  } catch (error) {
    // Provider and transport errors can include a credential-bearing RPC URL.
    const reason = error instanceof DeploymentError || error instanceof IdentityError
      ? error.message : "The finalized USDG deployment could not be verified through the Robinhood RPC.";
    return { available: false, reason };
  }
}
