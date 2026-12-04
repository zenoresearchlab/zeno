import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  encodeDeployData, formatEther, getAddress, getContractAddress, isAddress, isHash, keccak256,
  maxUint256, toHex, zeroAddress, zeroHash, type Abi, type Hex, type PublicClient,
} from "viem";
import { robinhoodClient } from "../lib/assets/robinhood";
import { inspectMainnetUsdg } from "./robinhood-usdg-preflight";

const usage = "Supply --sender ADDRESS --verifier ADDRESS --verifier-code-hash BYTES32 --guardian ADDRESS --cap-units INTEGER.";
class PlanError extends Error {}

export function parseUsdgPlanArgs(args: string[]) {
  const fields = ["sender", "verifier", "verifier-code-hash", "guardian", "cap-units"] as const;
  const options = Object.fromEntries(fields.map(name => [name, { type: "string", multiple: true } as const]));
  let values;
  try {
    ({ values } = parseArgs({ args, options, strict: true, allowPositionals: false }));
  } catch {
    throw new PlanError(usage);
  }
  const requireField = (name: typeof fields[number]) => {
    const supplied = values[name];
    if (!supplied || supplied.length !== 1) throw new PlanError("Supply exactly one --" + name + ".");
    return supplied[0];
  };
  const address = (name: "sender" | "verifier" | "guardian") => {
    const value = requireField(name);
    if (!isAddress(value) || value.toLowerCase() === zeroAddress)
      throw new PlanError("Invalid or zero address for --" + name + ".");
    return getAddress(value);
  };
  const sender = address("sender"), verifier = address("verifier"), guardian = address("guardian");
  const hash = requireField("verifier-code-hash");
  if (!isHash(hash) || hash.toLowerCase() === zeroHash) throw new PlanError("Supply the expected nonzero verifier runtime code hash.");
  const cap = requireField("cap-units");
  if (!/^[1-9][0-9]{0,77}$/.test(cap) || BigInt(cap) > maxUint256)
    throw new PlanError("Cap must be a positive uint256 in six-decimal USDG base units.");
  return { sender, verifier, guardian, verifierCodeHash: hash.toLowerCase() as Hex, capUnits: BigInt(cap) };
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

  const [nonce, balance, price, estimate] = await Promise.all([
    client.getTransactionCount({ address: intent.sender, blockTag: "pending" }),
    client.getBalance({ address: intent.sender, blockTag: "pending" }),
    client.getGasPrice(),
    client.estimateGas({ account: intent.sender, data, value: BigInt(0), blockTag: "pending" }),
  ]);
  if (price <= BigInt(0) || estimate <= BigInt(0)) throw new PlanError("No positive deployment gas quote was returned.");
  const predictedVault = getContractAddress({ from: intent.sender, nonce: BigInt(nonce) });
  if (predictedVault === intent.guardian) throw new PlanError("The vault cannot be its own guardian.");
  const gas = (estimate * BigInt(120) + BigInt(99)) / BigInt(100);
  const estimatedFee = estimate * price;
  const maximumFee = gas * price;
  return {
    kind: "unsigned-vault-creation",
    chainId: token.chainId, tokenObservation: token,
    verifier: intent.verifier, verifierCodeHash: intent.verifierCodeHash,
    guardian: intent.guardian, exposureCapUnits: intent.capUnits.toString(),
    predictedVault, creationDataHash: keccak256(data),
    estimatedGas: estimate.toString(), gasPriceWei: price.toString(), gasHeadroomPercent: 20,
    estimatedFeeWei: estimatedFee.toString(), estimatedFeeETH: formatEther(estimatedFee),
    maximumFeeWei: maximumFee.toString(), maximumFeeETH: formatEther(maximumFee),
    senderPendingBalanceWei: balance.toString(), funded: balance >= maximumFee,
    transaction: {
      chainId: toHex(token.chainId), from: intent.sender, nonce: toHex(nonce), value: "0x0",
      data, gas: toHex(gas), gasPrice: toHex(price),
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    const plan = await planUsdgVault(robinhoodClient(4663), process.argv.slice(2));
    console.log(JSON.stringify(plan, null, 2));
    if (!plan.funded) {
      console.error("Insufficient pending ETH balance for the quoted deployment fee ceiling.");
      process.exitCode = 1;
    }
  })().catch(error => {
    // An upstream RPC exception can include credentials, request data or provider-specific URLs.
    const detail = error instanceof PlanError ? error.message : "Check the Robinhood finalized archive RPC and deployment gas estimate.";
    console.error("Unable to prepare an unsigned USDG deployment.", detail);
    process.exitCode = 1;
  });
}
