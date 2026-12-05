import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { robinhoodClient } from "../lib/assets/robinhood";
import { IdentityError, inspectMainnetUsdg } from "../lib/usdg/issuer";
export { inspectMainnetUsdg } from "../lib/usdg/issuer";

async function main() {
  const observation = await inspectMainnetUsdg(robinhoodClient(4663));
  console.log(JSON.stringify(observation, null, 2));
  if (observation.paused) {
    console.error("USDG transfers are paused at this checkpoint.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Provider errors may contain credentials or raw request parameters.
    const detail = error instanceof IdentityError ? error.message : "Check the RPC configuration and finalized archive state.";
    console.error("USDG preflight inconclusive.", detail);
    process.exitCode = 1;
  });
}
