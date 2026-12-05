import type { DatabaseSync } from "node:sqlite";
import { getProtocolDb } from "../protocol/db";
import { isHostedOnVercel } from "../protocol/paths";
import { RedisWalletStorage, redisWalletConfig } from "./redis";
import {
  authenticateStoredChallenge, issueStoredChallenge, prepareWalletStore, sqliteWalletStorage,
  WalletAuthError, walletTokenHash, type WalletStorage,
} from "./session";

function storageFor(env: NodeJS.ProcessEnv, localDatabase: () => DatabaseSync): WalletStorage {
  const remote = redisWalletConfig(env);
  if (remote) return new RedisWalletStorage(remote.url, remote.token, remote.namespace);
  if (isHostedOnVercel(env)) {
    throw new WalletAuthError(503, "Wallet sign-in is not configured. Connect a Redis session store in the Vercel project settings and redeploy.");
  }
  return sqliteWalletStorage(localDatabase);
}

export function getWorkspaceWalletStore(env: NodeJS.ProcessEnv = process.env, localDatabase = () => prepareWalletStore(getProtocolDb())) {
  const storage = storageFor(env, localDatabase);
  return {
    issue(address: unknown, chainId: unknown, origin: string, allowed: number[], previous?: string) {
      return issueStoredChallenge(storage, address, chainId, origin, allowed, previous);
    },
    verify(token: string | undefined, signature: unknown, origin: string, allowed: number[], previous?: string) {
      return authenticateStoredChallenge(storage, token, signature, origin, allowed, previous);
    },
    async read(token?: string) {
      const hash = walletTokenHash(token);
      const session = hash ? await storage.session(hash) : null;
      return session && session.expiresAt > Date.now() ? { ...session } : null;
    },
    async revoke(token?: string, challenge?: string) {
      await storage.revoke(walletTokenHash(token), walletTokenHash(challenge));
    },
    async limit(bucket: string, limit: number) {
      await storage.limit(bucket, limit, Date.now());
    },
  };
}
