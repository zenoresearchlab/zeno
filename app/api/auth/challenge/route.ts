import type { NextRequest } from "next/server";
import { CHALLENGE_SECONDS, issueChallenge } from "@/lib/auth/session";
import { assertSameOrigin, authBody, authDb, authErrorResponse, authJson, challengeCookie, setAuthCookie, supportedChainIds } from "@/lib/auth/server";

export async function POST(request: NextRequest) {
  try {
    const origin = assertSameOrigin(request);
    const { address, chainId } = await authBody(request);
    const result = issueChallenge(authDb(), address, chainId, origin, supportedChainIds(), request.cookies.get(challengeCookie)?.value);
    const response = authJson({ message: result.message });
    setAuthCookie(response, challengeCookie, result.token, origin, CHALLENGE_SECONDS);
    return response;
  } catch (error) { return authErrorResponse(error); }
}
