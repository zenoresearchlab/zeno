import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  decodeEventLog,
  encodeDeployData,
  formatEther,
  getAddress,
  isAddressEqual,
  isHash,
  isHex,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  toHex,
  zeroAddress,
  TransactionNotFoundError,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionSerialized,
} from "viem";
import artifacts from "../lib/contracts/robinhood-asset-artifacts.json";
import {
  robinhoodClient,
  robinhoodGenesis,
  robinhoodManifestPath,
  verifyRobinhoodManifest,
  type RobinhoodManifest,
} from "../lib/assets/robinhood";
import { startDeploymentWallet } from "./robinhood-wallet-server";

type Chain = 4663 | 46630;
type DeploymentIntent = { chain: Chain; operator: Address; sender: Address };
const factory = artifacts.RobinhoodAssetDeployment;
class SetupError extends Error {}

function factoryData(operator: Address) {
  return encodeDeployData({ abi: factory.abi, bytecode: factory.bytecode as Hex, args: [operator] });
}

function requireAddress(value: string | undefined, field: string) {
  try {
    const address = getAddress(value || "");
    if (address !== zeroAddress) return address;
  } catch {
    /* Use a short diagnostic independent of the user's CLI input. */
  }
  throw new SetupError("Supply a nonzero EVM address for --" + field + ".");
}

async function checkNetwork(client: PublicClient, chain: Chain) {
  const [actual, genesis] = await Promise.all([
    client.getChainId(),
    client.getBlock({ blockNumber: BigInt(0) }),
  ]);
  if (actual !== chain || genesis.hash !== robinhoodGenesis[chain])
    throw new SetupError("RPC does not match the selected Robinhood chain ID and genesis.");
}

export async function deploymentPlan(client: PublicClient, intent: DeploymentIntent) {
  const data = factoryData(intent.operator);
  const [estimate, price, nonce, balance] = await Promise.all([
    client.estimateGas({ account: intent.sender, data, value: BigInt(0) }),
    client.getGasPrice(),
    client.getTransactionCount({ address: intent.sender, blockTag: "pending" }),
    client.getBalance({ address: intent.sender }),
  ]);
  // The wallet can review this ceiling. The rollup estimate includes its L1 data charge.
  const gas = (estimate * BigInt(120) + BigInt(99)) / BigInt(100);
  return {
    chainId: intent.chain,
    operator: intent.operator,
    sender: intent.sender,
    estimatedGas: estimate.toString(),
    gasPriceWei: price.toString(),
    maximumFeeWei: (gas * price).toString(),
    maximumFeeETH: formatEther(gas * price),
    balanceWei: balance.toString(),
    funded: balance >= gas * price,
    dataHash: keccak256(data),
    transaction: {
      chainId: toHex(intent.chain),
      from: intent.sender,
      data,
      value: "0x0",
      nonce: toHex(nonce),
      gas: toHex(gas),
      gasPrice: toHex(price),
    },
  };
}

export async function checkSignedDeployment(
  serialized: TransactionSerialized,
  intent: DeploymentIntent,
  maximumFee: bigint,
) {
  const tx = parseTransaction(serialized);
  if (tx.type !== "legacy" && tx.type !== "eip1559")
    throw new SetupError("Use a legacy EIP-155 or EIP-1559 contract creation transaction.");
  if (
    tx.chainId !== intent.chain ||
    tx.to != null ||
    (tx.value ?? BigInt(0)) !== BigInt(0) ||
    tx.data !== factoryData(intent.operator) ||
    !tx.r ||
    !tx.s
  )
    throw new SetupError("Signed transaction does not match the expected network, factory and operator.");
  const signer = await recoverTransactionAddress({ serializedTransaction: serialized });
  if (!isAddressEqual(signer, intent.sender))
    throw new SetupError("The deployment signer differs from --sender.");
  const price = tx.type === "legacy" ? tx.gasPrice : tx.maxFeePerGas;
  if (!price || !tx.gas || maximumFee <= BigInt(0) || tx.gas * price > maximumFee)
    throw new SetupError("Signed gas ceiling exceeds the approved deployment fee budget.");
  return { hash: keccak256(serialized), gas: tx.gas, nonce: tx.nonce, maximumFee: tx.gas * price };
}

export async function receiptManifest(
  client: PublicClient,
  intent: DeploymentIntent,
  deploymentTx: Hex,
): Promise<RobinhoodManifest> {
  const [receipt, tx] = await Promise.all([
    client.getTransactionReceipt({ hash: deploymentTx }),
    client.getTransaction({ hash: deploymentTx }),
  ]);
  if (
    receipt.status !== "success" ||
    !receipt.contractAddress ||
    tx.to !== null ||
    !isAddressEqual(tx.from, intent.sender) ||
    tx.value !== BigInt(0) ||
    tx.input !== factoryData(intent.operator)
  )
    throw new SetupError("Transaction did not install the reviewed factory and operator.");
  const events = receipt.logs.flatMap((log) => {
    if (!isAddressEqual(log.address, receipt.contractAddress!)) return [];
    try {
      const result = decodeEventLog({
        abi: factory.abi,
        eventName: "Installed",
        data: log.data,
        topics: log.topics,
      });
      return [result.args as unknown as { token: Address; endpoint: Address; operator: Address }];
    } catch {
      return [];
    }
  });
  if (events.length !== 1 || !isAddressEqual(events[0].operator, intent.operator))
    throw new SetupError("Expected one matching factory installation event.");
  const finalized = await client.getBlock({ blockTag: "finalized" });
  if (finalized.number == null || finalized.number < receipt.blockNumber)
    throw new SetupError(
      "Deployment is mined and awaiting finalized L2 status. Run record again later with the same hash.",
    );
  return {
    version: 1,
    chainId: intent.chain,
    genesisHash: robinhoodGenesis[intent.chain],
    deploymentTx,
    deploymentBlockHash: receipt.blockHash,
    factory: receipt.contractAddress,
    token: events[0].token,
    endpoint: events[0].endpoint,
    operator: intent.operator,
  };
}

async function saveManifest(path: string, manifest: RobinhoodManifest) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  try {
    try {
      await link(temp, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing: unknown = JSON.parse(await readFile(path, "utf8"));
      if (JSON.stringify(existing) !== JSON.stringify(manifest))
        throw new SetupError(
          "An existing different manifest occupies this path. Choose a new --out path to review the installation separately.",
        );
    }
  } finally {
    await unlink(temp);
  }
}

/** Only register the reviewed deployment once inclusion and L2 finality agree. */
export async function recordWalletDeployment(
  client: PublicClient,
  intent: DeploymentIntent,
  hash: Hex,
  path: string,
) {
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 15 * 60_000,
    pollingInterval: 2_000,
  });
  if (receipt.status !== "success" || !receipt.contractAddress)
    throw new SetupError("Wallet deployment did not succeed.");
  const deadline = Date.now() + 2 * 60 * 60_000;
  while (Date.now() < deadline) {
    const finalized = await client.getBlock({ blockTag: "finalized" });
    if (finalized.number != null && finalized.number >= receipt.blockNumber) {
      const manifest = await receiptManifest(client, intent, receipt.transactionHash);
      await verifyRobinhoodManifest(manifest, intent.chain, client);
      await saveManifest(path, manifest);
      return manifest;
    }
    await delay(30_000);
  }
  throw new SetupError(
    "Deployment is still awaiting finality. Resume registration with its transaction hash.",
  );
}

const usage = `Usage: npm run assets:robinhood -- <plan|wallet|broadcast|record> --chain <4663|46630> --operator <address> --sender <address>
  plan [--out <unsigned-plan.json>]      Estimate the atomic factory deployment; only RPC reads
  wallet                                 Open the printed loopback URL for review and wallet confirmation
  broadcast --signed <raw-tx-file> --max-fee-wei <integer>
                                         Send exactly the externally signed zero-value deployment
  record --tx <transaction-hash> [--out <manifest.json>]
                                         Verify finalized code and receipts; save the pinned manifest`;

async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      chain: { type: "string" },
      operator: { type: "string" },
      sender: { type: "string" },
      out: { type: "string" },
      signed: { type: "string" },
      "max-fee-wei": { type: "string" },
      tx: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (v.help) {
    console.log(usage);
    return;
  }
  const mode = positionals[0];
  if (
    positionals.length !== 1 ||
    !["plan", "wallet", "broadcast", "record"].includes(mode) ||
    (v.chain !== "4663" && v.chain !== "46630")
  )
    throw new SetupError(usage);
  const chain = Number(v.chain) as Chain;
  const intent = {
    chain,
    sender: requireAddress(v.sender, "sender"),
    operator: requireAddress(v.operator, "operator"),
  };
  const client = robinhoodClient(chain);
  await checkNetwork(client, chain);
  if (mode === "wallet") {
    const plan = await deploymentPlan(client, intent);
    const session = await startDeploymentWallet(plan, (hash) => {
      console.log("Wallet reported transaction:", hash);
      console.log(
        `Once finalized: npm run assets:robinhood -- record --chain ${chain} --sender ${intent.sender} --operator ${intent.operator} --tx ${hash}`,
      );
      setTimeout(session.close, 2000).unref();
      const path = resolve(v.out || robinhoodManifestPath(chain));
      void recordWalletDeployment(client, intent, hash, path)
        .then((manifest) =>
          console.log("Finalized Robinhood asset endpoint:", manifest.endpoint, "Manifest:", path),
        )
        .catch(() =>
          console.error(
            "The deployment could not yet be registered. Use the record command above to recheck its finalized receipt.",
          ),
        );
    });
    console.log(
      `Review ${plan.maximumFeeETH} ETH maximum estimated gas for chain ${chain} in the browser with your deployment wallet extension:\n${session.url}\nThe review URL expires after 15 minutes.`,
    );
    return;
  }
  if (mode === "plan") {
    const plan = await deploymentPlan(client, intent);
    if (v.out) {
      await writeFile(v.out, JSON.stringify(plan, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      console.log(JSON.stringify({ ...plan, transaction: undefined, output: v.out }, null, 2));
    } else console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (mode === "record") {
    if (!v.tx || !isHash(v.tx)) throw new SetupError("Supply the confirmed factory --tx hash.");
    const manifest = await receiptManifest(client, intent, v.tx);
    await verifyRobinhoodManifest(manifest, chain, client);
    const path = resolve(v.out || robinhoodManifestPath(chain));
    await saveManifest(path, manifest);
    console.log(JSON.stringify({ path, ...manifest }, null, 2));
    return;
  }
  if (!v.signed || !v["max-fee-wei"] || !/^[1-9]\d*$/.test(v["max-fee-wei"]))
    throw new SetupError(
      "Broadcast requires a signed transaction file and an explicit positive --max-fee-wei budget.",
    );
  const raw = (await readFile(v.signed, "utf8")).trim();
  if (!isHex(raw) || raw.length > 131074 || raw.length < 4)
    throw new SetupError("Invalid signed transaction file.");
  const serialized = raw as TransactionSerialized;
  const checked = await checkSignedDeployment(serialized, intent, BigInt(v["max-fee-wei"]));
  try {
    const known = await client.getTransaction({ hash: checked.hash });
    if (known.hash === checked.hash) {
      console.log("Deployment already broadcast. Use record after finalization:", checked.hash);
      return;
    }
  } catch (error) {
    if (!(error instanceof TransactionNotFoundError)) throw error;
  }
  const [estimate, balance, nextNonce] = await Promise.all([
    client.estimateGas({ account: intent.sender, data: factoryData(intent.operator), value: BigInt(0) }),
    client.getBalance({ address: intent.sender }),
    client.getTransactionCount({ address: intent.sender, blockTag: "pending" }),
  ]);
  if (balance < checked.maximumFee || checked.gas < estimate || nextNonce !== checked.nonce)
    throw new SetupError("Insufficient gas budget or changed account nonce. Review a fresh deployment plan.");
  // This is the CLI's only broadcast call. Every property above is covered by the external signature.
  console.log("Deployment transaction hash:", checked.hash);
  const sent = await client.sendRawTransaction({ serializedTransaction: serialized });
  if (sent !== checked.hash)
    throw new SetupError("RPC returned an unexpected hash. Check the printed transaction on the explorer.");
  console.log("Submitted. Use record with the same hash after finalization.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    // RPC errors can contain a provider URL, raw signed bytes or request calldata.
    console.error(
      e instanceof SetupError
        ? e.message
        : "Deployment step failed. Check the wallet, RPC, receipt finality, file paths and command options.",
    );
    process.exitCode = 1;
  });
}
