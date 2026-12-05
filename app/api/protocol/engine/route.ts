import { withEngineWallet } from "@/lib/engine/http";
import { workspaceEngineHistory, workspaceEngineExecution } from "@/lib/engine/runtime-store";

export function GET(request: Request) {
  return withEngineWallet(request, (owner) => {
    const execution = new URL(request.url).searchParams.get("execution");
    return execution === null ? workspaceEngineHistory(owner) : workspaceEngineExecution(owner, execution);
  });
}
