import type { NextRequest } from "next/server";
import { assertSameOrigin, authErrorResponse, authJson, getWalletSession, sessionCookie } from "../auth/server";
import { readSmallJson } from "../gateway/api";

const apiPath = "/api/protocol/assets";
const forwardedHeader = "x-zeno-forwarded-assets";
const unavailable = () => authJson({ error: "The Robinhood Testnet asset service is unavailable." }, 503);

export function testnetBackendOrigin(configured: string) {
  const target = new URL(configured);
  if (target.protocol !== "https:" || target.username || target.password || target.pathname !== "/" ||
      target.search || target.hash) throw new Error("Expected an HTTPS operator origin.");
  return target;
}

// Only the configured persistent host receives the session cookie. Its ordinary
// assets route revalidates the session and charges the request limit once.
export async function forwardTestnetAssets(request: NextRequest): Promise<Response | null> {
  const configured = process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN?.trim();
  if (!configured) return null;

  const token = request.cookies.get(sessionCookie)?.value;
  let wallet;
  let origin;
  try {
    const session = token && await getWalletSession(token);
    if (!session) return authJson({ error: "Wallet authentication required." }, 401);
    if (session.chainId !== 46630) return null;
    wallet = session.address;
    if (request.method === "POST") origin = assertSameOrigin(request);
  } catch (error) { return authErrorResponse(error); }

  let target;
  try {
    target = testnetBackendOrigin(configured);
    if (target.origin === request.nextUrl.origin || request.headers.has(forwardedHeader)) {
      return unavailable();
    }
  } catch { return unavailable(); }
  target.pathname = apiPath;
  if (request.method === "GET" && request.nextUrl.searchParams.get("balanceRef") === "1")
    target.searchParams.set("balanceRef", "1");

  const headers = new Headers({ Cookie: `${sessionCookie}=${token}`, [forwardedHeader]: "1" });
  let body;
  if (origin) {
    try {
      const input = await readSmallJson(request);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
      body = JSON.stringify(input);
    } catch { return authJson({ error: "A valid asset request of at most 8192 bytes is required." }, 400); }
    headers.set("Origin", origin);
    headers.set("Content-Type", "application/json");
  }

  try {
    const upstream = await fetch(target, {
      method: request.method, body, headers, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    // Two capped history lists can be present in an operator's snapshot.
    const result = await readSmallJson(upstream, 1024 * 1024);
    if (!result || typeof result !== "object" || Array.isArray(result)) return unavailable();
    if (!upstream.ok) {
      if (upstream.status < 400 || typeof result.error !== "string") return unavailable();
      return authJson({ error: result.error.slice(0, 180) }, upstream.status);
    }
    if (request.method === "GET" && (result.chain !== 46630 || typeof result.available !== "boolean" ||
        typeof result.wallet !== "string" || result.wallet.toLowerCase() !== wallet.toLowerCase())) return unavailable();
    return authJson(result, upstream.status);
  } catch { return unavailable(); }
}
