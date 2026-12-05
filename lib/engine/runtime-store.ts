import { redisWalletConfig } from "../auth/redis";
import { isHostedOnVercel } from "../protocol/paths";
import { RedisEngineStore } from "./redis-store";
import { encryptedResult, engineHistory, EngineError, readEngineExecution } from "./store";

// The local Gateway binds payloads and executions in the same SQLite transaction.
// Only the standalone Engine in a Vercel deployment uses the shared Redis store.
export function hostedEngineStore() {
  if (!isHostedOnVercel()) return null;
  const config = redisWalletConfig();
  if (!config) throw new EngineError("Configure the shared workspace Redis store to use the hosted Engine.", 503);
  return new RedisEngineStore(config);
}

export function workspaceEngineHistory(owner: string) {
  return hostedEngineStore()?.history(owner) ?? engineHistory(owner);
}

export function workspaceEngineExecution(owner: string, id: string) {
  return hostedEngineStore()?.execution(owner, id) ?? readEngineExecution(owner, id);
}

export function workspaceEncryptedResult(owner: string, job: string) {
  return hostedEngineStore()?.result(owner, job) ?? encryptedResult(owner, job);
}
