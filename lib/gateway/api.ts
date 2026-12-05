import { getWalletSession, assertSameOrigin, authErrorResponse, authJson } from "../auth/server";
import { getWorkspaceWalletStore } from "../auth/workspace-store";
import { ProtocolStorageUnavailable } from "../protocol/db";
import type { Address } from "./types";

type Session = { address: Address; chainId: number };
export async function withWallet(request: Request, handler: (session: Session) => Promise<unknown>) {
  let session: Session | null;
  try {
    session = await getWalletSession();
    if (!session) return authJson({ error: "Wallet authentication required." }, 401);
    const write = request.method !== "GET";
    if (write) assertSameOrigin(request);
    const bucket = `gateway:${write ? "write" : "read"}:${session.address.toLowerCase()}`;
    await getWorkspaceWalletStore().limit(bucket, write ? 45 : 120);
  } catch (e) { return authErrorResponse(e); }
  try {
    return Response.json(await handler(session), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof ProtocolStorageUnavailable) return authJson({ error: e.message }, 503);
    // Never return RPC request bodies, transaction encodings or library exceptions.
    const error =
      e instanceof Error && Object.getPrototypeOf(e) === Error.prototype
        ? e.message.split("\n")[0].slice(0, 180)
        : "Request failed. Check the verified local route and try again.";
    return Response.json({ error }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
export async function readSmallJson(request: Request | Response, maxBytes = 8192) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new Error("JSON body required.");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing request.");
  let length = 0,
    value = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value: part } = await reader.read();
    if (done) break;
    length += part.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Error("Request exceeds the metadata size limit.");
    }
    value += decoder.decode(part, { stream: true });
  }
  return JSON.parse(value + decoder.decode());
}
