import type { NextRequest } from "next/server";
import { CHALLENGE_SECONDS } from "@/lib/auth/session";
import { getWorkspaceWalletStore } from "@/lib/auth/workspace-store";
import { assertSameOrigin, authBody, authErrorResponse, authJson, challengeCookie, setAuthCookie, supportedChainIds } from "@/lib/auth/server";

export async function POST(request: NextRequest) {
  try {
    const origin = assertSameOrigin(request);
    const { address, chainId } = await authBody(request);
    const result = await getWorkspaceWalletStore().issue(address, chainId, origin, supportedChainIds(), request.cookies.get(challengeCookie)?.value);
    const response = authJson({ message: result.message });
    setAuthCookie(response, challengeCookie, result.token, origin, CHALLENGE_SECONDS);
    return response;
  } catch (error) { return authErrorResponse(error); }
}
