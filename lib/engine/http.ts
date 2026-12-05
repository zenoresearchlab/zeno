import { assertSameOrigin, authErrorResponse, getWalletSession } from "../auth/server";
import { WalletAuthError } from "../auth/session";
import { getProtocolDb, ProtocolStorageUnavailable } from "../protocol/db";
import { EngineError } from "./store";

export async function withEngineWallet(
  request: Request,
  action: (address: string) => unknown | Promise<unknown>,
) {
  try {
    if (request.method !== "GET") {
      try {
        assertSameOrigin(request);
      } catch (error) {
        return authErrorResponse(error);
      }
    }
    const session = await getWalletSession();
    if (!session) throw new EngineError("Authenticate your wallet to access the Engine.", 401);
    if (request.method !== "GET") {
      const db = getProtocolDb(),
        bucket = Math.floor(Date.now() / 60000);
      db.exec(
        "CREATE TABLE IF NOT EXISTS engine_rate(owner TEXT PRIMARY KEY, window INTEGER NOT NULL, calls INTEGER NOT NULL)",
      );
      const changed = db
        .prepare(
          `INSERT INTO engine_rate VALUES(?,?,1) ON CONFLICT(owner) DO UPDATE SET
        window=excluded.window,calls=CASE WHEN window=excluded.window THEN calls+1 ELSE 1 END
        WHERE window<>excluded.window OR calls<30`,
        )
        .run(session.address.toLowerCase(), bucket);
      if (!changed.changes) throw new EngineError("Too many Engine requests. Try again in one minute.", 429);
    }
    return Response.json(await action(session.address), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof WalletAuthError) return authErrorResponse(error);
    return Response.json(
      { error: error instanceof EngineError || error instanceof ProtocolStorageUnavailable ? error.message : "The Engine is currently unavailable." },
      {
        status: error instanceof EngineError ? error.status : 503,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
}

export async function engineBody(request: Request, maximum: number): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    throw new EngineError("Expected a JSON request.", 415);
  if (Number(request.headers.get("content-length")) > maximum)
    throw new EngineError("Request exceeds the Engine input limit.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new EngineError("Missing request body.");
  const pieces: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.length;
      if (total > maximum) {
        await reader.cancel();
        throw new EngineError("Request exceeds the Engine input limit.", 413);
      }
      pieces.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(pieces).toString("utf8"));
  } catch {
    throw new EngineError("Invalid JSON body.");
  }
}
