import { createHash } from "node:crypto";
import { redisWalletConfig } from "../auth/redis";
import { getWorkspaceWalletStore } from "../auth/workspace-store";
import type { AssetKmsCommand } from "./asset-envelope";
import { createAssetKeyPolicy, PolicyError } from "./key-policy";
import { hostedAssetLedger, type RedisAssetLedger } from "./redis-ledger";
import { wrappedAssetKeys } from "./wrapped-keys";

const unavailable = () => new Error("Asset key service unavailable.");

async function start(ledger: RedisAssetLedger, config: NonNullable<ReturnType<typeof redisWalletConfig>>) {
  const keys = wrappedAssetKeys({
    ...config, kmsKey: ledger.kmsKey, ledgerGuard: ledger.kmsLedgerGuardKey,
  }, process.env.ZENO_TESTNET_KMS_WRAPPING_KEY);
  const sessions = getWorkspaceWalletStore();
  const dispatch = await createAssetKeyPolicy({
    hostedExits: true,
    sampleCipher: () => ledger.sampleCipher(),
    provision: keys.provision,
    session: (token) => sessions.read(token),
    async canReadTransfer(command, reader, reference) {
      const row = await ledger.byId(command.request);
      if (!row || row.chain !== command.chain || row.owner !== command.owner.toLowerCase() ||
          row.binding !== command.binding || row.amount_ref !== reference ||
          (row.kind !== "send" && row.kind !== "bridge")) return false;
      return ledger.canReadAmount(row, reader);
    },
  });
  return async (command: AssetKmsCommand) => {
    await keys.check();
    return dispatch(command);
  };
}

let cached: { id: string; ready: ReturnType<typeof start> } | undefined;

export async function dispatchHostedKeyCommand<T>(command: AssetKmsCommand): Promise<T> {
  try {
    const ledger = hostedAssetLedger(), config = redisWalletConfig();
    if (!ledger || !config) throw unavailable();
    const id = createHash("sha256").update(JSON.stringify([
      ledger.kmsKey, config.url, config.token, process.env.ZENO_TESTNET_KMS_WRAPPING_KEY,
    ])).digest("hex");
    if (cached?.id !== id) {
      const ready = start(ledger, config);
      cached = { id, ready };
      void ready.catch(() => { if (cached?.ready === ready) cached = undefined; });
    }
    const dispatch = await cached.ready;
    return await dispatch(command) as T;
  } catch (error) {
    if (error instanceof PolicyError) throw error;
    throw unavailable();
  }
}
