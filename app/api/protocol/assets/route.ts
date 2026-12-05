import type { NextRequest } from "next/server";
import { sessionCookie } from "@/lib/auth/server";
import { readSmallJson, withWallet } from "@/lib/gateway/api";
import { assetAction, assetSnapshot } from "@/lib/assets/service";
import { forwardTestnetAssets } from "@/lib/assets/testnet-backend";

export async function GET(request: NextRequest) {
  const forwarded = await forwardTestnetAssets(request);
  if (forwarded) return forwarded;
  const includeBalanceRef = new URL(request.url).searchParams.get("balanceRef") === "1";
  return withWallet(request, (session) => assetSnapshot(session, includeBalanceRef));
}

export async function POST(request: NextRequest) {
  const forwarded = await forwardTestnetAssets(request);
  if (forwarded) return forwarded;
  return withWallet(request, async (session) => {
    const input = await readSmallJson(request);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Error("Asset request required.");
    const token = request.cookies.get(sessionCookie)?.value;
    if (!token) throw new Error("Wallet authentication required.");
    return assetAction(session, token, input);
  });
}
