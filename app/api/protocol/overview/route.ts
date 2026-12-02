import { authErrorResponse, authJson, getWalletSession } from "@/lib/auth/server";
import { readOverview } from "@/lib/protocol/overview";

export async function GET() {
  try {
    const session = await getWalletSession();
    if (!session) return authJson({ error: "Authenticate your wallet to access this workspace." }, 401);
    return authJson(await readOverview(session.address));
  } catch (error) {
    return authErrorResponse(error);
  }
}
