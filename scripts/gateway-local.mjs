// Start two disposable EVMs on loopback and deploy a real, operator-relayed route.
import { randomInt } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http } from "viem";
import { deployLocalAssets } from "./deploy-asset-pair.mjs";

const artifacts = createRequire(import.meta.url)("../lib/contracts/local-artifacts.json");

const configuredSourcePort = () => Number(process.env.ZENO_LOCAL_SOURCE_PORT ?? 8545);
const configuredDestinationPort = () => Number(process.env.ZENO_LOCAL_DESTINATION_PORT ?? 8546);

async function assertPortAvailable(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid loopback port.");
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", () =>
      reject(new Error("Local relay port is already in use or unavailable: " + port)),
    );
    listener.listen({ host: "127.0.0.1", port, exclusive: true }, resolve);
  });
  await new Promise((resolve) => listener.close(resolve));
}

export async function startLocalRoute({
  sourcePort = configuredSourcePort(),
  destinationPort = configuredDestinationPort(),
} = {}) {
  if (sourcePort === destinationPort) throw new Error("The two domains need distinct loopback ports.");
  await Promise.all([assertPortAvailable(sourcePort), assertPortAvailable(destinationPort)]);
  const nodes = [];
  const stop = () => nodes.forEach((node) => node.kill("SIGTERM"));
  async function start(id, port) {
    // A randomized genesis field distinguishes this child from a different listener
    // that acquires the same port between the availability check and Anvil binding.
    const genesisBaseFee = randomInt(800_000_000, 1_800_000_000);
    const child = spawn(
      "anvil",
      [
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--chain-id",
        String(id),
        "--block-base-fee-per-gas",
        String(genesisBaseFee),
        "--no-cors",
        "--silent",
      ],
      { stdio: "ignore" },
    );
    nodes.push(child);
    let startupError;
    child.on("error", (error) => {
      startupError = error;
    });
    const transport = http(`http://127.0.0.1:${port}`, { retryCount: 0, timeout: 3500 });
    const client = createPublicClient({ transport });
    for (let i = 0; i < 60; i++) {
      await delay(50);
      if (startupError || child.exitCode !== null || child.signalCode !== null)
        throw new Error("Cannot start local Anvil. Check the binary and loopback ports.");
      try {
        const [chainId, genesis] = await Promise.all([
          client.getChainId(),
          client.getBlock({ blockNumber: 0n }),
        ]);
        if (chainId === id && genesis.baseFeePerGas === BigInt(genesisBaseFee)) {
          const wallet = createWalletClient({ transport });
          const [account] = await wallet.getAddresses();
          return { client, wallet, account, genesisHash: genesis.hash };
        }
      } catch {
        /* startup */
      }
    }
    throw new Error("Local EVM did not start.");
  }
  async function deploy(node, name, args) {
    const { abi, bytecode } = artifacts[name];
    const hash = await node.wallet.deployContract({
      abi,
      bytecode,
      args,
      account: node.account,
      chain: null,
    });
    const receipt = await node.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Local deployment failed.");
    return { address: receipt.contractAddress, hash, blockHash: receipt.blockHash };
  }
  try {
    const source = await start(31337, sourcePort);
    const dest = await start(31338, destinationPort);
    const sourceDeployment = await deploy(source, "SourceGateway", [31338n]);
    const receiver = await deploy(dest, "CrossChainReceiver", [
      31337n,
      sourceDeployment.address,
      dest.account,
    ]);
    const route = {
      sourceChain: 31337,
      destinationChain: 31338,
      source: sourceDeployment.address,
      destination: receiver.address,
      sourceGenesis: source.genesisHash,
      destinationGenesis: dest.genesisHash,
      sourceBlock: sourceDeployment.blockHash,
      destinationBlock: receiver.blockHash,
      sourceTx: sourceDeployment.hash,
      destinationTx: receiver.hash,
      operator: dest.account,
      assets: await deployLocalAssets(source, dest),
    };
    return { route, source, dest, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { route, stop } = await startLocalRoute();
  const filename = resolve(process.env.ZENO_GATEWAY_MANIFEST || ".zeno/local-route.json");
  try {
    mkdirSync(dirname(filename), { recursive: true });
    writeFileSync(filename + ".tmp", JSON.stringify(route, null, 2), { mode: 0o600 });
    renameSync(filename + ".tmp", filename);
    console.log(
      `Two local test chains are ready on ports ${configuredSourcePort()} and ${configuredDestinationPort()}. Start ZENO with ZENO_LOCAL_CHAINS=1 and matching port settings. Keep this process running.`,
    );
  } catch (error) {
    stop();
    throw error;
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
