import { withWallet } from "@/lib/gateway/api";
import { resolveUsdgDeployment } from "@/lib/usdg/deployment";

let verification: ReturnType<typeof resolveUsdgDeployment> | undefined;

export async function GET(request: Request) {
  return withWallet(request, async () => {
    // Polling wallets can share the same in-flight checkpoint read.
    verification ??= resolveUsdgDeployment().finally(() => { verification = undefined; });
    return verification;
  });
}
