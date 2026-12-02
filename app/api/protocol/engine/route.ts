import { withEngineWallet } from "@/lib/engine/http";
import { engineHistory, readEngineExecution } from "@/lib/engine/store";

export function GET(request: Request) {
  return withEngineWallet(request, (owner) => {
    const execution = new URL(request.url).searchParams.get("execution");
    return execution === null ? engineHistory(owner) : readEngineExecution(owner, execution);
  });
}
