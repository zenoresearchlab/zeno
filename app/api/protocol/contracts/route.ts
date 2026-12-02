import { withWallet, readSmallJson } from "@/lib/gateway/api";
import { gatewaySnapshot } from "@/lib/gateway/service";
import { listDeployments } from "@/lib/gateway/store";
import { handleContractAction } from "@/lib/contracts/service";
export async function GET(request: Request) {
  return withWallet(request, async (session) => {
    const { route, reason, available } = await gatewaySnapshot(session.address);
    return { route, reason, available, deployments: listDeployments(session.address) };
  });
}
export async function POST(request: Request) {
  return withWallet(request, async (session) =>
    handleContractAction(session.address, session.chainId, await readSmallJson(request)),
  );
}
