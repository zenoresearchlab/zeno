import { engineBody, withEngineWallet } from "@/lib/engine/http";
import { registerEncryptedPair } from "@/lib/engine/service";

export function POST(request: Request) {
  return withEngineWallet(request, async (owner) =>
    registerEncryptedPair(owner, await engineBody(request, 360000)),
  );
}
