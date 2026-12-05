import {
  constants,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import initialize from "node-seal/throws_wasm_node_umd.js";
import { isAddress, type Address, type Hex } from "viem";
import type { WalletSession } from "../auth/session";
import { checkEnvelope, createBfvContext } from "../engine/bfv";
import { MAX_ASSET_UNITS } from "./asset-client-crypto";
import {
  assetCipherRef,
  readAssetBody,
  type AssetBody,
  type AssetKmsCommand,
} from "./asset-envelope";
import { evaluateAssetDelta } from "./asset-evaluator";
import { assetSlots, hasRangeViolation } from "./asset-encoding";
import { matchesAssetNetwork } from "./network-mode";

export class PolicyError extends Error {}
function deny(message = "Asset request was not authorized."): never {
  throw new PolicyError(message);
}
export type AssetKeys = { version: 1; secret: string; admission: string; authentication: string };

export type AmountDisclosure = Extract<AssetKmsCommand, { action: "amount" }>;
type MaybeAsync<T> = T | Promise<T>;
type KeyStorage = {
  hostedExits?: boolean;
  sampleCipher(): MaybeAsync<string | null | undefined>;
  provision(generate: () => AssetKeys, existingCipher: boolean): MaybeAsync<AssetKeys>;
  session(token: string): Promise<WalletSession | null>;
  canReadTransfer(command: AmountDisclosure, reader: Address, reference: Hex): MaybeAsync<boolean>;
};

async function loadParameters() {
  const seal = await initialize();
  return { seal, context: createBfvContext(seal, 38) };
}
let parameters: ReturnType<typeof loadParameters> | undefined;

export async function createAssetKeyPolicy(storage: KeyStorage) {
  const stored = await storage.sampleCipher();
  const { seal, context } = await (parameters ??= loadParameters().catch(error => {
    parameters = undefined;
    throw error;
  }));
  const file = await storage.provision(() => {
    const generator = seal.KeyGenerator(context), secret = generator.secretKey();
    try {
      const ingress = generateKeyPairSync("rsa", { modulusLength: 3072 });
      return {
        version: 1,
        secret: secret.save(seal.ComprModeType.none),
        admission: ingress.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        authentication: randomBytes(32).toString("hex"),
      };
    } finally {
      secret.delete();
      generator.delete();
    }
  }, Boolean(stored));
  const privateKey = createPrivateKey(file.admission),
    publicIngress = createPublicKey(privateKey);
  const authKey = Buffer.from(file.authentication, "hex");
  const key =
    "zeno-assets-prefix-v1:" +
    createHash("sha256")
      .update(publicIngress.export({ type: "spki", format: "der" }))
      .digest("hex");
  const publicContext = { id: key, ingressKey: publicIngress.export({ format: "jwk" }) };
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
  // Only authenticated wallet reads, exit checks and verified SEAL transitions
  // may open ciphertext through this policy.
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
    const verified = await storage.session(token);
    if (!verified || !matchesAssetNetwork(verified.chainId)) return deny();
    return verified;
  }

  if (stored) {
    const first = readAssetBody(stored);
    authenticated(stored, first.kind);
  }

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
      case "balance":
      case "checkExit": {
        if (command.action === "checkExit" && !storage.hostedExits) return deny();
        const scope = account(command.owner, command.chain),
          reader = await session(command.token);
        if (reader.address.toLowerCase() !== command.owner.toLowerCase() || reader.chainId !== command.chain)
          return deny();
        const balance = command.balance === null
          ? BigInt(0)
          : openTrusted(authenticated(command.balance, "balance", scope).cipher)[0];
        if (command.action === "balance") return balance.toString();
        const units = checkUnits(command.units);
        if (units > balance) return "insufficient";
        return units === balance ? "full" : "partial";
      }
      case "amount": {
        account(command.owner, command.chain);
        const reader = (await session(command.token)).address.toLowerCase() as Address;
        const amount = authenticated(command.amount, "amount", binding(command.binding));
        binding(command.request);
        if (!await storage.canReadTransfer(command, reader, assetCipherRef(command.amount))) return deny();
        return openTrusted(amount.cipher)[0].toString();
      }
      default:
        return deny();
    }
  };
}
