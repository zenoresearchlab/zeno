// Add confidential assets to a running disposable Gateway pair without resetting either chain.
import { closeSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { verifiedRoute, localClient, type LocalDomain } from "../lib/gateway/transport";
import { verifiedAssetRoute, assetOperator } from "../lib/assets/contracts";
import { deployLocalAssets } from "./deploy-asset-pair.mjs";

async function main() {
  const filename = resolve(process.env.ZENO_GATEWAY_MANIFEST || ".zeno/local-route.json");
  const lock = filename + ".assets.lock";
  const fd = openSync(lock, "wx", 0o600);
  try {
    const original = readFileSync(filename, "utf8");
    const route = await verifiedRoute();
    if (!("assets" in route)) {
      const node = (chain: LocalDomain) => ({
        client: localClient(chain),
        wallet: assetOperator(chain, route),
        account: route.operator,
      });
      const assets = await deployLocalAssets(node(31337), node(31338));
      if (readFileSync(filename, "utf8") !== original)
        throw new Error("Local route changed during installation.");
      const temporary = filename + ".assets-" + process.pid;
      writeFileSync(temporary, JSON.stringify({ ...route, assets }, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
      renameSync(temporary, filename);
    }
    console.log(JSON.stringify((await verifiedAssetRoute()).assets, null, 2));
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
main().catch(() => {
  console.error(
    "Asset installation failed. Check the local route manifest, local chains toggle, ports and operator.",
  );
  process.exitCode = 1;
});
