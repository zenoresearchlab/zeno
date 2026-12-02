// Disposable stand-in with the selected chain ID. It never takes an external RPC URL.
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { createPublicClient, createWalletClient, http } from "viem";

export async function startRobinhoodEvm(chainId = 4663) {
  if (![4663, 46630, 31337].includes(chainId)) throw new Error("Unknown test chain");
  const portProbe = createServer();
  await new Promise((ok, fail) => portProbe.once("error", fail).listen(0, "127.0.0.1", ok));
  const port = portProbe.address().port;
  await new Promise((ok) => portProbe.close(ok));
  const baseFee = randomInt(500000000, 1500000000);
  const node = spawn(
    "anvil",
    [
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--chain-id",
      String(chainId),
      "--block-base-fee-per-gas",
      String(baseFee),
      "--no-cors",
      "--silent",
    ],
    { stdio: "ignore" },
  );
  const stop = () => node.kill("SIGTERM");
  let failed;
  node.once("error", (e) => {
    failed = e;
  });
  const rpc = "http://127.0.0.1:" + port;
  const transport = http(rpc, { retryCount: 0, timeout: 1200 });
  const client = createPublicClient({ transport, pollingInterval: 50 });
  const wallet = createWalletClient({ transport, pollingInterval: 50 });
  try {
    for (let i = 0; i < 65; i++) {
      if (failed || node.exitCode !== null) throw new Error("Anvil did not start");
      await delay(50);
      try {
        const [id, genesis] = await Promise.all([client.getChainId(), client.getBlock({ blockNumber: 0n })]);
        if (id === chainId && genesis.baseFeePerGas === BigInt(baseFee)) {
          return { client, wallet, accounts: await wallet.getAddresses(), rpc, stop };
        }
      } catch {
        /* node starting */
      }
    }
    throw new Error("Timed out starting disposable Anvil");
  } catch (error) {
    stop();
    throw error;
  }
}
