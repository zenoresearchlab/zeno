import { getWalletSession, assertSameOrigin } from "../auth/server";
import { getProtocolDb } from "../protocol/db";
import type { Address } from "./types";

type Session = { address: Address; chainId: number };
export async function withWallet(request: Request, handler: (session: Session) => Promise<unknown>) {
  const session = await getWalletSession();
  if (!session) return Response.json({ error: "Wallet authentication required." }, { status: 401 });
  const write = request.method !== "GET";
  if (write) {
    try {
      assertSameOrigin(request);
    } catch {
      return Response.json({ error: "Untrusted request origin." }, { status: 403 });
    }
  }
  const conn = getProtocolDb(),
    bucket = Math.floor(Date.now() / 60000);
  conn.exec(
    "CREATE TABLE IF NOT EXISTS gateway_limits(owner TEXT NOT NULL,action TEXT NOT NULL,bucket INTEGER,used INTEGER,PRIMARY KEY(owner,action))",
  );
  const limit = conn
    .prepare(
      "INSERT INTO gateway_limits VALUES(?,?,?,1) ON CONFLICT(owner,action) DO UPDATE SET bucket=excluded.bucket, used=CASE WHEN bucket=excluded.bucket THEN used+1 ELSE 1 END RETURNING used",
    )
    .get(session.address.toLowerCase(), write ? "write" : "read", bucket);
  if (Number(limit?.used) > (write ? 45 : 120))
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  try {
    return Response.json(await handler(session), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    // Never return RPC request bodies, transaction encodings or library exceptions.
    const error =
      e instanceof Error && Object.getPrototypeOf(e) === Error.prototype
        ? e.message.split("\n")[0].slice(0, 180)
        : "Request failed. Check the verified local route and try again.";
    return Response.json({ error }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
export async function readSmallJson(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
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
    if (length > 8192) {
      await reader.cancel();
      throw new Error("Request exceeds the metadata size limit.");
    }
    value += decoder.decode(part, { stream: true });
  }
  return JSON.parse(value + decoder.decode());
}
