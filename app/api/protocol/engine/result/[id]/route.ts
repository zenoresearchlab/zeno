import { withEngineWallet } from "@/lib/engine/http";
import { workspaceEncryptedResult } from "@/lib/engine/runtime-store";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withEngineWallet(request, async (owner) => workspaceEncryptedResult(owner, (await params).id));
}
