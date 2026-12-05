import { randomUUID } from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Hex } from "viem";
import { getWorkspaceWalletStore } from "../lib/auth/workspace-store";
import type { AssetKmsCommand } from "../lib/assets/asset-envelope";
import { createAssetKeyPolicy, PolicyError, type AmountDisclosure, type AssetKeys } from "../lib/assets/key-policy";
import { ledgerPath, protocolDirectory } from "../lib/protocol/paths";

function existingRecord(): string | undefined {
  const path = ledgerPath();
  if (!existsSync(path)) return;
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    if (database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='asset_ciphers'").get())
      return database.prepare("SELECT body FROM asset_ciphers LIMIT 1").get()?.body as string | undefined;
  } finally {
    database.close();
  }
}

function provision(generate: () => AssetKeys, existingCipher: boolean): AssetKeys {
  const root = process.env.ZENO_ASSET_KMS_DIR || resolve(protocolDirectory(), "asset-keys");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = lstatSync(root);
  if (!dir.isDirectory() || dir.mode & 0o077) throw new Error("Private key directory permissions required.");
  const filename = join(root, "keys-v1.json");
  function read(): AssetKeys {
    const stat = lstatSync(filename);
    if (!stat.isFile() || stat.mode & 0o077) throw new Error("Private key file permissions required.");
    const record = JSON.parse(readFileSync(filename, "utf8")) as AssetKeys;
    if (record.version !== 1 || !/^[a-f0-9]{64}$/.test(record.authentication))
      throw new Error("Invalid key store.");
    return record;
  }
  try {
    return read();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (existingCipher || existingRecord()) throw new Error("Restore the key that belongs to the existing asset ledger.");
  const temporary = filename + "." + randomUUID();
  try {
    const record = generate();
    writeFileSync(temporary, JSON.stringify(record), { flag: "wx", mode: 0o600, flush: true });
    // Publish the complete file atomically. Concurrent workers must use the winner's key.
    try {
      linkSync(temporary, filename);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  } finally {
    try {
      unlinkSync(temporary);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  return read();
}

function createLocalPolicy() {
  let db: DatabaseSync | undefined;
  function database() {
    return (db ??= new DatabaseSync(ledgerPath(), { readOnly: true }));
  }
  function canReadTransfer(command: AmountDisclosure, reader: string, reference: Hex) {
    const row = database().prepare(
      "SELECT owner,recipient,status FROM asset_operations WHERE id=? AND chain=? AND owner=? AND binding=? AND amount_ref=? AND kind IN ('send','bridge')",
    ).get(command.request, command.chain, command.owner.toLowerCase(), command.binding, reference);
    if (!row) return false;
    if (reader === row.owner) return true;
    if (row.status !== "completed") return false;
    return reader === row.recipient || Boolean(database().prepare(
      "SELECT 1 FROM asset_grants WHERE operation_id=? AND reader=? AND purpose='transfer amount' AND expires_at>?",
    ).get(command.request, reader, Date.now()));
  }
  return createAssetKeyPolicy({
    sampleCipher: existingRecord, provision, canReadTransfer,
    session: (token) => getWorkspaceWalletStore(process.env, database).read(token),
  });
}

if (process.send) {
  const ready = createLocalPolicy();
  // Startup failure is reported through caller IPC without printing sensitive state.
  void ready.catch(() => undefined);
  process.on("disconnect", () => process.exit(0));
  process.on("message", async ({ id, command }: { id: number; command: AssetKmsCommand }) => {
    try {
      const policy = await ready;
      process.send?.({ id, ok: true, data: await policy(command) });
    } catch (e) {
      process.send?.({
        id,
        ok: false,
        error: e instanceof PolicyError ? e.message : "Asset key service unavailable.",
      });
    }
  });
}
