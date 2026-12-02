import type { SEALLibrary } from "node-seal/implementation/seal";
import type { Context } from "node-seal/implementation/context";
import { inputValue, type EngineOperation } from "./types";

export function createBfvContext(seal: SEALLibrary, plainModulusBits: 20 | 38 = 20) {
  const parameters = seal.EncryptionParameters(seal.SchemeType.bfv);
  const coefficients = seal.CoeffModulus.BFVDefault(4096, seal.SecurityLevel.tc128);
  const modulus = seal.PlainModulus.Batching(4096, plainModulusBits);
  try {
    parameters.setPolyModulusDegree(4096);
    parameters.setCoeffModulus(coefficients);
    parameters.setPlainModulus(modulus);
    const context = seal.Context(parameters, true, seal.SecurityLevel.tc128);
    if (!context.parametersSet()) {
      context.delete();
      throw new Error("BFV parameters unavailable.");
    }
    return context;
  } finally {
    modulus.delete();
    coefficients.delete();
    parameters.delete();
  }
}

// SEAL 4.1, uncompressed BFV ciphertext with degree 4096 and two coefficient moduli.
// Bound both outer and nested buffers before handing any bytes to native deserialization.
export function checkEnvelope(bytes: Uint8Array, polynomials: 2 | 3) {
  const words = polynomials * 4096 * 2;
  if (bytes.length !== 113 + words * 8) throw new Error("Invalid BFV envelope size.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const offset of [0, 89]) {
    if (
      view.getUint16(offset, true) !== 0xa15e ||
      bytes[offset + 2] !== 16 ||
      bytes[offset + 3] !== 4 ||
      bytes[offset + 4] !== 1 ||
      bytes[offset + 5] !== 0 ||
      view.getBigUint64(offset + 8, true) !== BigInt(bytes.length - offset)
    )
      throw new Error("Invalid BFV serialization.");
  }
  if (
    bytes[48] !== 0 ||
    view.getBigUint64(49, true) !== BigInt(polynomials) ||
    view.getBigUint64(57, true) !== BigInt(4096) ||
    view.getBigUint64(65, true) !== BigInt(2) ||
    view.getBigUint64(105, true) !== BigInt(words)
  )
    throw new Error("Unexpected BFV ciphertext parameters.");
}

export function hasValidInputs(seal: SEALLibrary, context: Context, bytes: Uint8Array) {
  checkEnvelope(bytes, 2);
  const value = seal.CipherText();
  try {
    value.loadArray(context, bytes);
    if (value.isTransparent) throw new Error("A sealed input is required.");
  } finally {
    value.delete();
  }
}

export function evaluateCiphertexts(
  seal: SEALLibrary,
  context: Context,
  operation: EngineOperation,
  a: Uint8Array,
  b: Uint8Array,
): Uint8Array {
  checkEnvelope(a, 2);
  checkEnvelope(b, 2);
  const left = seal.CipherText(),
    right = seal.CipherText(),
    result = seal.CipherText(),
    evaluator = seal.Evaluator(context);
  try {
    left.loadArray(context, a);
    right.loadArray(context, b);
    switch (operation) {
      case "add":
        evaluator.add(left, right, result);
        break;
      case "subtract":
        evaluator.sub(left, right, result);
        break;
      case "multiply":
        evaluator.multiply(left, right, result);
        break;
    }
    return result.saveArray(seal.ComprModeType.none);
  } finally {
    evaluator.delete();
    result.delete();
    right.delete();
    left.delete();
  }
}

export function createClientKey(seal: SEALLibrary) {
  const context = createBfvContext(seal),
    generator = seal.KeyGenerator(context);
  const publicKey = generator.createPublicKey(),
    secret = generator.secretKey();
  const encryptor = seal.Encryptor(context, publicKey),
    decryptor = seal.Decryptor(context, secret);
  const encoder = seal.BatchEncoder(context);
  publicKey.delete();
  secret.delete();
  generator.delete();
  return {
    id: crypto.randomUUID(),
    encrypt(value: number) {
      const plain = seal.PlainText(),
        cipher = seal.CipherText();
      try {
        encoder.encode(Int32Array.of(inputValue(value)), plain);
        encryptor.encrypt(plain, cipher);
        return cipher.saveArray(seal.ComprModeType.none);
      } finally {
        cipher.delete();
        plain.delete();
      }
    },
    decrypt(bytes: Uint8Array, operation: EngineOperation) {
      checkEnvelope(bytes, operation === "multiply" ? 3 : 2);
      const cipher = seal.CipherText(),
        plain = seal.PlainText();
      try {
        cipher.loadArray(context, bytes);
        decryptor.decrypt(cipher, plain);
        return Number(encoder.decode(plain, true)[0]);
      } finally {
        plain.delete();
        cipher.delete();
      }
    },
    dispose() {
      encoder.delete();
      decryptor.delete();
      encryptor.delete();
      context.delete();
    },
  };
}
