import type { NextRequest } from "next/server";
import { getWorkspaceWalletStore } from "@/lib/auth/workspace-store";
import { assertSameOrigin, authBody, authErrorResponse, authJson, challengeCookie, sessionCookie, setAuthCookie } from "@/lib/auth/server";

export async function POST(request: NextRequest) {
  try {
    const origin = assertSameOrigin(request);
    const body = request.body ? await authBody(request) : {};
    const token = request.cookies.get(sessionCookie)?.value;
    const store = getWorkspaceWalletStore();
    const current = await store.read(token);
    // A stale tab may be closing a session after a different account signed in.
    if (current && body.expected !== undefined) {
      const expected = body.expected as Partial<typeof current> | null;
      if (current.address !== expected?.address || current.chainId !== expected.chainId || current.expiresAt !== expected.expiresAt) {
        return authJson({ signedOut: true });
      }
    }
    await store.revoke(token, request.cookies.get(challengeCookie)?.value);
    const response = authJson({ signedOut: true });
    setAuthCookie(response, sessionCookie, "", origin, 0);
    setAuthCookie(response, challengeCookie, "", origin, 0);
    return response;
  } catch (error) { return authErrorResponse(error); }
}
