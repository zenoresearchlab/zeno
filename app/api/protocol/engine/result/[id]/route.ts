import { withEngineWallet } from "@/lib/engine/http";
import { encryptedResult } from "@/lib/engine/store";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withEngineWallet(request, async (owner) => encryptedResult(owner, (await params).id));
}
