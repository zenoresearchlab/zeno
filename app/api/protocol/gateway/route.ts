import { withWallet, readSmallJson } from "@/lib/gateway/api";
import { prepareMessage, resumeMessage, gatewaySnapshot } from "@/lib/gateway/service";
export async function GET(request: Request) {
  return withWallet(request, (session) => gatewaySnapshot(session.address));
}
export async function POST(request: Request) {
  return withWallet(request, async (session) => {
    const data = await readSmallJson(request);
    if (data.action === "prepare") return prepareMessage(session.address, session.chainId, data);
    if (data.action === "resume" && typeof data.id === "string")
      return resumeMessage(session.address, data.id, data.submittedTx);
    throw new Error("Unknown gateway action.");
  });
}
