import {
  constants,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import initialize from "node-seal/throws_wasm_node_umd.js";
import type { Context } from "node-seal/implementation/context";
import type { SEALLibrary } from "node-seal/implementation/seal";
import { isAddress } from "viem";
import { getWorkspaceWalletStore } from "../lib/auth/workspace-store";
import { checkEnvelope, createBfvContext } from "../lib/engine/bfv";
import { MAX_ASSET_UNITS } from "../lib/assets/asset-client-crypto";
import {
  assetCipherRef,
  readAssetBody,
  type AssetBody,
  type AssetKmsCommand,
} from "../lib/assets/asset-envelope";
import { evaluateAssetDelta } from "../lib/assets/asset-evaluator";
import { assetSlots, hasRangeViolation } from "../lib/assets/asset-encoding";
import { matchesAssetNetwork } from "../lib/assets/network-mode";
import { ledgerPath, protocolDirectory } from "../lib/protocol/paths";

class PolicyError extends Error {}
function deny(message = "Asset request was not authorized."): never {
  throw new PolicyError(message);
}
type Keys = { version: 1; secret: string; admission: string; authentication: string };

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

function provision(seal: SEALLibrary, context: Context): Keys {
  const root = process.env.ZENO_ASSET_KMS_DIR || resolve(protocolDirectory(), "asset-keys");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = lstatSync(root);
  if (!dir.isDirectory() || dir.mode & 0o077) throw new Error("Private key directory permissions required.");
  const filename = join(root, "keys-v1.json");
  function read(): Keys {
    const stat = lstatSync(filename);
    if (!stat.isFile() || stat.mode & 0o077) throw new Error("Private key file permissions required.");
    const record = JSON.parse(readFileSync(filename, "utf8")) as Keys;
    if (record.version !== 1 || !/^[a-f0-9]{64}$/.test(record.authentication))
      throw new Error("Invalid key store.");
    return record;
  }
  try {
    return read();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (existingRecord()) throw new Error("Restore the key that belongs to the existing asset ledger.");
  const generator = seal.KeyGenerator(context),
    secret = generator.secretKey();
  const temporary = filename + "." + randomUUID();
  try {
    const ingress = generateKeyPairSync("rsa", { modulusLength: 3072 });
    const record: Keys = {
      version: 1,
      secret: secret.save(seal.ComprModeType.none),
      admission: ingress.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      authentication: randomBytes(32).toString("hex"),
    };
    writeFileSync(temporary, JSON.stringify(record), { flag: "wx", mode: 0o600, flush: true });
    // Publish the complete file atomically. Concurrent workers must use the winner's key.
    try {
      linkSync(temporary, filename);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  } finally {
    secret.delete();
    generator.delete();
    try {
      unlinkSync(temporary);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  return read();
}

async function createPolicy() {
  const seal = await initialize(),
    context = createBfvContext(seal, 38);
  const file = provision(seal, context);
  const secret = seal.SecretKey();
  secret.load(context, file.secret);
  const generator = seal.KeyGenerator(context, secret),
    publicKey = generator.createPublicKey();
  const encryptor = seal.Encryptor(context, publicKey),
    decryptor = seal.Decryptor(context, secret),
    encoder = seal.BatchEncoder(context);
  publicKey.delete();
  generator.delete();
  secret.delete();
  const privateKey = createPrivateKey(file.admission),
    publicIngress = createPublicKey(privateKey);
  const authKey = Buffer.from(file.authentication, "hex");
  const key =
    "zeno-assets-prefix-v1:" +
    createHash("sha256")
      .update(publicIngress.export({ type: "spki", format: "der" }))
      .digest("hex");
  const publicContext = { id: key, ingressKey: publicIngress.export({ format: "jwk" }) };
  let db: DatabaseSync | undefined;

  function database() {
    return (db ??= new DatabaseSync(ledgerPath(), { readOnly: true }));
  }
  function sign(kind: AssetBody["kind"], scope: string, cipher: string) {
    return createHmac("sha256", authKey)
      .update(JSON.stringify([1, key, kind, scope, cipher]))
      .digest("hex");
  }
  function pack(kind: AssetBody["kind"], scope: string, value: bigint) {
    const plain = seal.PlainText(),
      cipher = seal.CipherText();
    try {
      encoder.encode(assetSlots(kind, value), plain);
      encryptor.encrypt(plain, cipher);
      const bytes = Buffer.from(cipher.saveArray(seal.ComprModeType.none)).toString("base64");
      return JSON.stringify({
        version: 1,
        key,
        kind,
        scope,
        cipher: bytes,
        mac: sign(kind, scope, bytes),
      } satisfies AssetBody);
    } finally {
      cipher.delete();
      plain.delete();
    }
  }
  function authenticated(wire: string, kind: AssetBody["kind"], scope?: string) {
    let body: AssetBody;
    try {
      body = readAssetBody(wire);
    } catch {
      return deny("Invalid authenticated asset state.");
    }
    if (
      body.kind !== kind ||
      body.key !== key ||
      (scope !== undefined && body.scope !== scope) ||
      !timingSafeEqual(Buffer.from(sign(kind, body.scope, body.cipher), "hex"), Buffer.from(body.mac, "hex"))
    )
      return deny("Invalid authenticated asset state.");
    return body;
  }
  // The only callers below are a signed session disclosure and verification of
  // the deterministic SEAL result from two KMS-authenticated operands.
  function openTrusted(ciphertext: string) {
    const bytes = Buffer.from(ciphertext, "base64");
    checkEnvelope(bytes, 2);
    const cipher = seal.CipherText(),
      plain = seal.PlainText();
    try {
      cipher.loadArray(context, bytes);
      if (decryptor.invariantNoiseBudget(cipher) < 5) return deny("Encrypted evaluation failed.");
      decryptor.decrypt(cipher, plain);
      return encoder.decodeBigInt(plain, true);
    } finally {
      plain.delete();
      cipher.delete();
    }
  }
  function checkUnits(raw: string) {
    if (!/^[1-9][0-9]{0,10}$/.test(raw)) return deny("Invalid mock asset amount.");
    const value = BigInt(raw);
    if (value > MAX_ASSET_UNITS) return deny("Amount exceeds the mock asset limit.");
    return value;
  }
  function binding(id: string) {
    if (!/^0x[\da-f]{64}$/.test(id)) return deny();
    return id;
  }
  function account(owner: string, chain: number) {
    if (!isAddress(owner) || !matchesAssetNetwork(chain)) return deny();
    return chain + ":" + owner.toLowerCase();
  }
  async function session(token: string) {
    const verified = await getWorkspaceWalletStore(process.env, database).read(token);
    if (!verified || !matchesAssetNetwork(verified.chainId)) return deny();
    return verified;
  }

  const stored = existingRecord();
  if (stored) {
    const first = readAssetBody(stored);
    authenticated(stored, first.kind);
  }

  return async function policy(command: AssetKmsCommand) {
    switch (command.action) {
      case "context":
        return publicContext;
      case "public":
        return pack("amount", binding(command.binding), checkUnits(command.units));
      case "admit": {
        const scope = binding(command.binding);
        if (typeof command.sealed !== "string" || !/^[\w+/]{512}$/.test(command.sealed))
          return deny("Invalid sealed asset amount.");
        let units: string;
        try {
          units = privateDecrypt(
            {
              key: privateKey,
              padding: constants.RSA_PKCS1_OAEP_PADDING,
              oaepHash: "sha256",
              oaepLabel: Buffer.from(key + ":" + scope),
            },
            Buffer.from(command.sealed, "base64"),
          ).toString("utf8");
        } catch {
          return deny("Invalid sealed asset amount.");
        }
        return pack("amount", scope, checkUnits(units));
      }
      case "transition": {
        const scope = account(command.owner, command.chain);
        if (command.direction !== "debit" && command.direction !== "credit") return deny();
        const amount = authenticated(command.amount, "amount");
        let expected = amount.cipher;
        if (command.previous !== null) {
          const previous = authenticated(command.previous, "balance", scope);
          expected = evaluateAssetDelta(seal, context, previous.cipher, amount.cipher, command.direction);
        } else if (command.direction === "debit") return deny("Insufficient confidential balance.");
        if (expected !== command.candidate) return deny("Encrypted evaluation failed.");
        const slots = openTrusted(expected);
        // The evaluator computed both the scalar delta and its comparison lanes
        // homomorphically. The trusted service opens the zero-test predicate and
        // refreshes the representation for the next comparison. Initial credits
        // are already bounded by admission and need no comparison against zero.
        if (command.previous !== null && hasRangeViolation(slots, command.direction)) {
          return deny(
            command.direction === "debit"
              ? "Insufficient confidential balance."
              : "Amount exceeds the mock asset limit.",
          );
        }
        return pack("balance", scope, slots[0]);
      }
      case "balance": {
        const scope = account(command.owner, command.chain),
          reader = await session(command.token);
        if (reader.address.toLowerCase() !== command.owner.toLowerCase() || reader.chainId !== command.chain)
          return deny();
        return command.balance === null
          ? "0"
          : openTrusted(authenticated(command.balance, "balance", scope).cipher)[0].toString();
      }
      case "amount": {
        account(command.owner, command.chain);
        const reader = (await session(command.token)).address.toLowerCase();
        const amount = authenticated(command.amount, "amount", binding(command.binding));
        const row = database()
          .prepare(
            "SELECT owner,recipient,status FROM asset_operations WHERE id=? AND chain=? AND owner=? AND binding=? AND amount_ref=? AND kind IN ('send','bridge')",
          )
          .get(
            binding(command.request),
            command.chain,
            command.owner.toLowerCase(),
            command.binding,
            assetCipherRef(command.amount),
          );
        if (!row) return deny();
        if (reader !== row.owner) {
          if (row.status !== "completed") return deny();
          if (
            reader !== row.recipient &&
            !database()
              .prepare(
                "SELECT 1 FROM asset_grants WHERE operation_id=? AND reader=? AND purpose='transfer amount' AND expires_at>?",
              )
              .get(command.request, reader, Date.now())
          )
            return deny();
        }
        return openTrusted(amount.cipher)[0].toString();
      }
      default:
        return deny();
    }
  };
}

if (process.send) {
  const ready = createPolicy();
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
