import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getProtocolDb } from "@/lib/protocol/db";
import { getProtocolNetworks } from "@/lib/protocol/networks";
import { checkedOrigin, prepareWalletStore, readWalletSession, WalletAuthError } from "./session";

export const challengeCookie = "zeno_wallet_challenge";
export const sessionCookie = "zeno_wallet_session";
export const authDb = () => prepareWalletStore(getProtocolDb());
export const supportedChainIds = () => getProtocolNetworks().map(network => network.id);

export async function getWalletSession() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;
  const session = readWalletSession(authDb(), token);
  return session && supportedChainIds().includes(session.chainId) ? session : null;
}

export function assertSameOrigin(request: Request) {
  return checkedOrigin(request, process.env.ZENO_APP_ORIGIN);
}

export async function authBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new WalletAuthError(415, "Send an application/json request.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new WalletAuthError(400, "Request body required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 4096) { await reader.cancel(); throw new WalletAuthError(413, "Request is too large."); }
    chunks.push(part.value);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* Return the same validation error for malformed input. */ }
  throw new WalletAuthError(400, "Expected a JSON object.");
}

export function authJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

export function setAuthCookie(response: NextResponse, name: string, value: string, origin: string, maxAge: number) {
  response.cookies.set(name, value, { httpOnly: true, sameSite: "strict", secure: origin.startsWith("https:"), path: "/", maxAge });
}

export function authErrorResponse(error: unknown) {
  return error instanceof WalletAuthError ? authJson({ error: error.message }, error.status) : authJson({ error: "Workspace service is unavailable." }, 503);
}
