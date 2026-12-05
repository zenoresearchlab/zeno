import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { redisCommand } from "../protocol/redis-rest";
import type { AssetKeys } from "./key-policy";

type RedisKeys = { url: string; token: string; kmsKey: string; ledgerGuard: string };
const unavailable = () => new Error("Asset key service unavailable.");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

// These keys share the asset ledger's Redis hash slot. The permanent identity and
// ledger sentinel prevent a cold start from silently creating a new key on loss.
const provision = `
  local blob = redis.call('GET', KEYS[1])
  local identity = redis.call('GET', KEYS[2])
  if blob and identity then return {blob, identity} end
  if blob or identity or ARGV[1] == '1' or redis.call('EXISTS', KEYS[3]) ~= 0 then return -1 end
  if not ARGV[2] then return 0 end
  redis.call('MSET', KEYS[1], ARGV[2], KEYS[2], ARGV[3])
  return {ARGV[2], ARGV[3]}
`;

function aad(redisKey: string) {
  return Buffer.from(JSON.stringify(["zeno:asset-keys:aes-256-gcm:v1", 46630, redisKey]));
}

function wrap(record: AssetKeys, key: Buffer, redisKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(redisKey));
  const clear = Buffer.from(JSON.stringify(record));
  try {
    const encrypted = Buffer.concat([cipher.update(clear), cipher.final()]);
    // Fixed-width version, IV and authentication tag followed by ciphertext.
    return Buffer.concat([Buffer.of(1), iv, cipher.getAuthTag(), encrypted]).toString("base64");
  } finally {
    clear.fill(0);
  }
}

function unwrap(encoded: string, key: Buffer, redisKey: string): AssetKeys {
  if (encoded.length > 512_000) throw unavailable();
  const blob = Buffer.from(encoded, "base64");
  if (blob.length <= 29 || blob[0] !== 1 || blob.toString("base64") !== encoded) throw unavailable();
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(1, 13));
  decipher.setAAD(aad(redisKey));
  decipher.setAuthTag(blob.subarray(13, 29));
  const provisional = decipher.update(blob.subarray(29));
  try {
    const clear = Buffer.concat([provisional, decipher.final()]);
    try {
      const value = JSON.parse(clear.toString("utf8")) as AssetKeys;
      if (value?.version !== 1 || typeof value.secret !== "string" || !value.secret ||
          typeof value.admission !== "string" || !value.admission ||
          !/^[a-f0-9]{64}$/.test(value.authentication)) throw unavailable();
      return value;
    } finally {
      clear.fill(0);
    }
  } finally {
    provisional.fill(0);
  }
}

export function wrappedAssetKeys(config: RedisKeys, wrappingSecret: string | undefined) {
  if (!wrappingSecret || !/^[a-fA-F0-9]{64}$/.test(wrappingSecret)) throw unavailable();
  const secret = wrappingSecret;
  const identityKey = config.kmsKey + ":identity";
  const keys = [config.kmsKey, identityKey, config.ledgerGuard];
  let identity: string | undefined;
  let blobChecksum: string | undefined;
  return {
    async provision(generate: () => AssetKeys, existingCipher: boolean) {
      const key = Buffer.from(secret, "hex");
      try {
        const command = ["EVAL", provision, keys.length, ...keys, existingCipher ? "1" : "0"];
        let result = await redisCommand(config.url, config.token, command);
        if (result === 0) {
          const candidate = wrap(generate(), key, config.kmsKey);
          result = await redisCommand(config.url, config.token, [...command, candidate, hash(candidate)]);
        }
        if (!Array.isArray(result) || result.length !== 2) throw unavailable();
        const [blob, marker] = result;
        if (typeof blob !== "string" || typeof marker !== "string" || hash(blob) !== marker) throw unavailable();
        const record = unwrap(blob, key, config.kmsKey);
        identity = marker;
        // Redis can check a warm worker's pinned ciphertext without returning
        // the entire blob. Cold workers always verify SHA-256 and the GCM tag.
        blobChecksum = createHash("sha1").update(blob).digest("hex");
        return record;
      } catch {
        throw unavailable();
      } finally {
        key.fill(0);
      }
    },
    async check() {
      if (!identity || !blobChecksum) throw unavailable();
      try {
        const result = await redisCommand(config.url, config.token, [
          "EVAL", `local blob = redis.call('GET', KEYS[1])
            if not blob or redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
            if not redis.sha1hex then return blob end
            return redis.sha1hex(blob) == ARGV[2] and 1 or 0`,
          2, config.kmsKey, identityKey, identity, blobChecksum,
        ]);
        if (result !== 1 && (typeof result !== "string" || hash(result) !== identity)) throw unavailable();
      } catch {
        throw unavailable();
      }
    },
  };
}
