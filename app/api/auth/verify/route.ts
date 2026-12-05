import type { NextRequest } from "next/server";
import { SESSION_SECONDS } from "@/lib/auth/session";
import { getWorkspaceWalletStore } from "@/lib/auth/workspace-store";
import { assertSameOrigin, authBody, authErrorResponse, authJson, challengeCookie, sessionCookie, setAuthCookie, supportedChainIds } from "@/lib/auth/server";

export async function POST(request: NextRequest) {
  try {
    const origin = assertSameOrigin(request);
    const { signature } = await authBody(request);
    const result = await getWorkspaceWalletStore().verify(request.cookies.get(challengeCookie)?.value, signature, origin, supportedChainIds(), request.cookies.get(sessionCookie)?.value);
    const response = authJson({ session: result.session });
    setAuthCookie(response, challengeCookie, "", origin, 0);
    setAuthCookie(response, sessionCookie, result.token, origin, SESSION_SECONDS);
    return response;
  } catch (error) { return authErrorResponse(error); }
}
