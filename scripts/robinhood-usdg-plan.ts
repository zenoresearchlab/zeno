import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  encodeDeployData, formatEther, getAddress, getContractAddress, isAddress, isHash, keccak256,
  maxUint256, toHex, zeroAddress, zeroHash, type Abi, type Address, type Hex, type PublicClient,
} from "viem";
import { compileVerifierSource } from "../proofs/usdg/compile-verifier.mjs";
import { robinhoodClient } from "../lib/assets/robinhood";
import { inspectMainnetUsdg } from "./robinhood-usdg-preflight";

class PlanError extends Error {}

function planFields(args: string[], fields: string[]) {
  const options = Object.fromEntries(fields.map(name => [name, { type: "string", multiple: true } as const]));
  let values;
  try {
    ({ values } = parseArgs({ args, options, strict: true, allowPositionals: false }));
  } catch {
    throw new PlanError("Expected options: " + fields.map(field => "--" + field).join(" ") + ".");
  }
  return (name: string) => {
    const supplied = values[name];
    if (!supplied || supplied.length !== 1 || !supplied[0]) throw new PlanError("Supply exactly one --" + name + ".");
    return supplied[0];
  };
}

function address(value: string, name: string) {
  if (!isAddress(value) || value.toLowerCase() === zeroAddress)
    throw new PlanError("Invalid or zero address for --" + name + ".");
  return getAddress(value);
}

function verifierHash(hash: string) {
  if (!isHash(hash) || hash.toLowerCase() === zeroHash) throw new PlanError("Supply the expected nonzero verifier runtime code hash.");
  return hash.toLowerCase() as Hex;
}

export function parseUsdgPlanArgs(args: string[]) {
  const requireField = planFields(args, ["sender", "verifier", "verifier-code-hash", "guardian", "cap-units"]);
  const sender = address(requireField("sender"), "sender");
  const verifier = address(requireField("verifier"), "verifier");
  const guardian = address(requireField("guardian"), "guardian");
  const verifierCodeHash = verifierHash(requireField("verifier-code-hash"));
  const cap = requireField("cap-units");
  if (!/^[1-9][0-9]{0,77}$/.test(cap) || BigInt(cap) > maxUint256)
    throw new PlanError("Cap must be a positive uint256 in six-decimal USDG base units.");
  return { sender, verifier, guardian, verifierCodeHash, capUnits: BigInt(cap) };
}

async function vaultCreationData(intent: ReturnType<typeof parseUsdgPlanArgs>) {
  try {
    const file = new URL("../lib/contracts/robinhood-usdg-vault.json", import.meta.url);
    const { RobinhoodUsdGVerificationVault: artifact } = JSON.parse(await readFile(file, "utf8"));
    const abi: Abi = artifact.abi;
    const constructor = abi.find(item => item.type === "constructor");
    if (constructor?.inputs.map(input => input.type).join(",") !== "address,bytes32,address,uint256" ||
        !/^0x(?:[0-9a-f]{2})+$/i.test(artifact.bytecode)) throw new Error();
    return encodeDeployData({
      abi, bytecode: artifact.bytecode,
      args: [intent.verifier, intent.verifierCodeHash, intent.guardian, intent.capUnits],
    });
  } catch {
    throw new PlanError("The compiled USDG vault artifact or constructor is invalid. Rebuild and review the vault artifact.");
  }
}

export async function planUsdgVault(client: PublicClient, args: string[]) {
  const intent = parseUsdgPlanArgs(args);
  const data = await vaultCreationData(intent);
  const token = await inspectMainnetUsdg(client);
  if (token.paused) throw new PlanError("Issuer USDG transfers were paused at the finalized checkpoint.");
  if (intent.verifier === getAddress(token.token)) throw new PlanError("The token cannot serve as the transition verifier.");
  if (!token.blockHash) throw new PlanError("Missing finalized token checkpoint.");
  const verifierCode = await client.getCode({
    address: intent.verifier, blockHash: token.blockHash, requireCanonical: true,
  });
  if (!verifierCode || verifierCode === "0x" || keccak256(verifierCode) !== intent.verifierCodeHash)
    throw new PlanError("Finalized verifier runtime code is absent or differs from the supplied hash.");

  const { predictedAddress: predictedVault, ...quote } = await quoteCreation(client, token.chainId, intent.sender, data);
  if (predictedVault === intent.guardian) throw new PlanError("The vault cannot be its own guardian.");
  return {
    kind: "unsigned-vault-creation", chainId: token.chainId, tokenObservation: token,
    verifier: intent.verifier, verifierCodeHash: intent.verifierCodeHash,
    guardian: intent.guardian, exposureCapUnits: intent.capUnits.toString(), predictedVault, ...quote,
  };
}

export async function planUsdgVerifier(client: PublicClient, args: string[]) {
  const field = planFields(args, ["sender", "artifacts", "manifest-sha256", "verifier-code-hash"]);
  const sender = address(field("sender"), "sender");
  const directory = field("artifacts");
  const artifactManifestSha256 = field("manifest-sha256");
  const verifierCodeHash = verifierHash(field("verifier-code-hash"));
  if (!/^[0-9a-f]{64}$/.test(artifactManifestSha256) || artifactManifestSha256 === zeroHash.slice(2))
    throw new PlanError("Supply the independently reviewed artifact manifest SHA-256.");
  const raw = await readFile(join(directory, "manifest.json")).catch(() => {
    throw new PlanError("Could not read manifest.json in the USDG release directory.");
  });
  if (createHash("sha256").update(raw).digest("hex") !== artifactManifestSha256)
    throw new PlanError("The proof artifact manifest differs from the reviewed digest.");
  let manifest;
  try { manifest = JSON.parse(raw.toString("utf8")); }
  catch { throw new PlanError("The USDG release manifest must be valid JSON."); }
  if (manifest?.profile !== "supplied-ceremony" || manifest.publicSignals !== 15)
    throw new PlanError("The verifier requires the supplied-ceremony release for the USDG circuit.");
  // The single-machine development transcripts still contain just one contribution
  // per phase when reimported. Independent participants must vouch for release pins.
  if (![manifest.phase1Contributions, manifest.phase2Contributions].every(
    count => Number.isSafeInteger(count) && count >= 2,
  )) throw new PlanError("The mainnet release requires multiparty ceremony records for both phases.");
  const name = "GeneratedGroth16Verifier.sol";
  const source = await readFile(join(directory, name)).catch(() => {
    throw new PlanError("Could not read the generated verifier source in the USDG release directory.");
  });
  if (createHash("sha256").update(source).digest("hex") !== manifest.sha256?.[name])
    throw new PlanError("The generated verifier source differs from the pinned manifest.");
  const artifact = compileVerifierSource(source.toString("utf8"));
  if (artifact.runtimeCodeHash !== verifierCodeHash)
    throw new PlanError("Rebuilt verifier runtime differs from the independently reviewed hash.");

  const token = await inspectMainnetUsdg(client);
  const { predictedAddress: predictedVerifier, ...quote } =
    await quoteCreation(client, token.chainId, sender, artifact.bytecode as Hex);
  return {
    kind: "unsigned-verifier-creation", chainId: token.chainId, tokenObservation: token,
    verifierCodeHash, artifactManifestSha256, predictedVerifier, ...quote,
  };
}

async function quoteCreation(client: PublicClient, chainId: number, sender: Address, data: Hex) {
  const [nonce, balance, price, estimate] = await Promise.all([
    client.getTransactionCount({ address: sender, blockTag: "pending" }),
    client.getBalance({ address: sender, blockTag: "pending" }),
    client.getGasPrice(),
    client.estimateGas({ account: sender, data, value: BigInt(0), blockTag: "pending" }),
  ]);
  if (price <= BigInt(0) || estimate <= BigInt(0)) throw new PlanError("No positive deployment gas quote was returned.");
  const gas = (estimate * BigInt(120) + BigInt(99)) / BigInt(100);
  const estimatedFee = estimate * price;
  const maximumFee = gas * price;
  return {
    predictedAddress: getContractAddress({ from: sender, nonce: BigInt(nonce) }), creationDataHash: keccak256(data),
    estimatedGas: estimate.toString(), gasPriceWei: price.toString(), gasHeadroomPercent: 20,
    estimatedFeeWei: estimatedFee.toString(), estimatedFeeETH: formatEther(estimatedFee),
    maximumFeeWei: maximumFee.toString(), maximumFeeETH: formatEther(maximumFee),
    senderPendingBalanceWei: balance.toString(), funded: balance >= maximumFee,
    transaction: {
      chainId: toHex(chainId), from: sender, nonce: toHex(nonce), value: "0x0",
      data, gas: toHex(gas), gasPrice: toHex(price),
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    const args = process.argv.slice(2);
    const client = robinhoodClient(4663);
    const plan = args[0] === "verifier" ? await planUsdgVerifier(client, args.slice(1)) : await planUsdgVault(client, args);
    console.log(JSON.stringify(plan, null, 2));
    if (!plan.funded) {
      console.error("Insufficient pending ETH balance for the quoted deployment fee ceiling.");
      process.exitCode = 1;
    }
  })().catch(error => {
    // An upstream RPC exception can include credentials, request data or provider-specific URLs.
    const detail = error instanceof PlanError ? error.message :
      "Check the release artifacts, pinned Solidity compiler, Robinhood finalized archive RPC and deployment gas estimate.";
    console.error("Unable to prepare an unsigned USDG deployment.", detail);
    process.exitCode = 1;
  });
}
