// Install both endpoints before publishing their addresses to any client.
import { createRequire } from "node:module";

const artifacts = createRequire(import.meta.url)("../lib/contracts/asset-artifacts.json");

export async function deployLocalAssets(source, destination) {
  if (
    (await source.client.getChainId()) !== 31337 ||
    (await destination.client.getChainId()) !== 31338 ||
    source.account.toLowerCase() !== destination.account.toLowerCase()
  ) {
    throw new Error("Expected paired local chains and a shared development operator.");
  }
  async function confirmed(node, hash) {
    const receipt = await node.client.waitForTransactionReceipt({
      hash,
      timeout: 15000,
      pollingInterval: 100,
    });
    if (receipt.status !== "success") throw new Error("Local asset installation transaction failed.");
    return receipt;
  }
  async function deploy(node, name, args) {
    const artifact = artifacts[name];
    const hash = await node.wallet.deployContract({
      chain: null,
      account: node.account,
      abi: artifact.abi,
      bytecode: artifact.bytecode,
      args,
    });
    const receipt = await confirmed(node, hash);
    if (
      !receipt.contractAddress ||
      (await node.client.getCode({ address: receipt.contractAddress })) !== artifact.runtime
    ) {
      throw new Error("Unexpected local asset bytecode.");
    }
    return { address: receipt.contractAddress, hash };
  }
  const token = await deploy(source, "MockUSDC", []);
  const args = [token.address, source.account];
  const [canonical, satellite] = await Promise.all([
    deploy(source, "ConfidentialAssetEndpoint", args),
    deploy(destination, "ConfidentialAssetEndpoint", args),
  ]);
  async function pair(node, endpoint, peer) {
    const hash = await node.wallet.writeContract({
      chain: null,
      account: node.account,
      address: endpoint,
      abi: artifacts.ConfidentialAssetEndpoint.abi,
      functionName: "pair",
      args: [peer],
    });
    await confirmed(node, hash);
  }
  await Promise.all([
    pair(source, canonical.address, satellite.address),
    pair(destination, satellite.address, canonical.address),
  ]);
  return {
    token: token.address,
    canonical: canonical.address,
    satellite: satellite.address,
    tokenTx: token.hash,
    canonicalTx: canonical.hash,
    satelliteTx: satellite.hash,
  };
}
