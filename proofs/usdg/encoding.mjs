import { concatHex, encodeAbiParameters, getAddress, keccak256, parseAbiParameters, stringToHex, toHex, zeroAddress } from "viem";

const scalarField = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const baseField = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
const limbLimit = 1n << 128n;
const uint256Limit = 1n << 256n;
const requestType = keccak256(stringToHex("Request(uint8 kind,address owner,address recipient,bytes32 nonce,uint256 publicAmount,bytes32 amountCommitment)"));
const transitionType = keccak256(stringToHex("Transition(bytes32 requestId,bytes32 previousOwner,bytes32 nextOwner,bytes32 previousRecipient,bytes32 nextRecipient)"));
const requestFields = parseAbiParameters("bytes32, uint8, address, address, bytes32, uint256, bytes32");
const stateFields = parseAbiParameters("bytes32, bytes32, bytes32, bytes32, bytes32, bytes32");
const proofPayload = parseAbiParameters(
  "(uint8 kind,address owner,address recipient,bytes32 nonce,uint256 publicAmount,bytes32 amountCommitment,bytes32 previousOwner,bytes32 nextOwner,bytes32 previousRecipient,bytes32 nextRecipient) transition," +
  "(uint256[2] a,uint256[2][2] b,uint256[2] c,uint256 bindingTag)[] legs",
);

function word(value) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) throw new TypeError("Expected a bytes32 hex string.");
  return value;
}

function unsigned(value, limit) {
  if (typeof value !== "bigint" && !(typeof value === "number" && Number.isSafeInteger(value)) &&
      !(typeof value === "string" && /^(?:[0-9]+|0x[0-9a-fA-F]+)$/.test(value))) {
    throw new TypeError("Expected an unsigned integer; use bigint or a string for large integers.");
  }
  const n = BigInt(value);
  if (n < 0n || n >= limit) throw new RangeError("Value is outside its unsigned field range.");
  return n;
}

function typedDigest(domain, fields) {
  return keccak256(concatHex(["0x1901", domain, keccak256(fields)]));
}

/** Reproduce vault.requestId(t) using the vault's domainSeparator(). */
export function requestId(domain, t) {
  word(domain);
  return typedDigest(domain, encodeAbiParameters(requestFields, [
    requestType, Number(unsigned(t.kind, 3n)), getAddress(t.owner), getAddress(t.recipient),
    word(t.nonce), unsigned(t.publicAmount, uint256Limit), word(t.amountCommitment),
  ]));
}

/** Reproduce vault.statementHash(t). domain is the vault's 32-byte domainSeparator(). */
export function statementHash(domain, t) {
  const request = requestId(domain, t);
  return typedDigest(domain, encodeAbiParameters(stateFields, [
    transitionType, request, word(t.previousOwner), word(t.nextOwner),
    word(t.previousRecipient), word(t.nextRecipient),
  ]));
}

function joinLimbs(high, low) {
  return toHex(unsigned(high, limbLimit) * limbLimit + unsigned(low, limbLimit), { size: 32 });
}

function g1(point) {
  if (!Array.isArray(point) || point.length !== 3 || unsigned(point[2], baseField) !== 1n) {
    throw new TypeError("Expected a normalized snarkjs G1 point.");
  }
  return [unsigned(point[0], baseField), unsigned(point[1], baseField)];
}

function g2(point) {
  if (!Array.isArray(point) || point.length !== 3 || !point.every(pair => Array.isArray(pair) && pair.length === 2) ||
      unsigned(point[2][0], baseField) !== 1n || unsigned(point[2][1], baseField) !== 0n) {
    throw new TypeError("Expected a normalized snarkjs G2 point.");
  }
  // snarkjs serializes Fq2 coefficients in the opposite order to the EVM pairing precompile.
  return [point[0], point[1]].map(pair => [unsigned(pair[1], baseField), unsigned(pair[0], baseField)]);
}

/** Pack snarkjs fullProve outputs in vault order: Shield, [transfer debit, credit], or Unshield. */
export function encodeVaultProof(transition, legProofs) {
  const kind = Number(unsigned(transition.kind, 3n));
  const transfer = kind === 1;
  const count = transfer ? 2 : 1;
  if (!Array.isArray(legProofs) || legProofs.length !== count) throw new TypeError("Wrong number of transition proofs.");
  const t = {
    ...transition, kind, owner: getAddress(transition.owner), recipient: getAddress(transition.recipient),
    publicAmount: unsigned(transition.publicAmount, uint256Limit),
  };
  const nonce = BigInt(word(t.nonce));
  const amount = unsigned(word(t.amountCommitment), scalarField);
  const previousOwner = unsigned(word(t.previousOwner), scalarField);
  const nextOwner = unsigned(word(t.nextOwner), scalarField);
  const previousRecipient = unsigned(word(t.previousRecipient), scalarField);
  const nextRecipient = unsigned(word(t.nextRecipient), scalarField);
  if (t.owner === zeroAddress || t.recipient === zeroAddress || nonce === 0n || nextOwner === 0n) {
    throw new RangeError("Missing actor, nonce or next owner commitment.");
  }
  if (transfer) {
    if (t.owner === t.recipient || t.publicAmount !== 0n || amount === 0n || nextRecipient === 0n) {
      throw new RangeError("Invalid confidential transfer fields.");
    }
  } else if (t.owner !== t.recipient || t.publicAmount === 0n || amount !== 0n ||
      previousRecipient !== 0n || nextRecipient !== 0n) {
    throw new RangeError("Invalid public custody fields.");
  }

  let proofDomain;
  const legs = legProofs.map(({ proof, publicSignals }, i) => {
    if (proof?.protocol !== "groth16" || proof.curve !== "bn128" ||
        !Array.isArray(publicSignals) || publicSignals.length !== 15) throw new TypeError("Expected a BN254 Groth16 leg with 15 public signals.");
    const signals = publicSignals.map(signal => unsigned(signal, scalarField));
    const domain = joinLimbs(signals[1], signals[2]);
    if (i === 0) proofDomain = domain;
    if (domain !== proofDomain || joinLimbs(signals[3], signals[4]) !== statementHash(domain, t)) {
      throw new RangeError("Proof domain or statement does not match the vault transition.");
    }
    const leg = transfer ? i + 1 : kind === 0 ? 0 : 3;
    const expected = [
      BigInt(leg), BigInt(t.owner), BigInt(t.recipient), nonce / limbLimit, nonce % limbLimit,
      t.publicAmount / limbLimit, t.publicAmount % limbLimit, amount,
      i === 0 ? previousOwner : previousRecipient, i === 0 ? nextOwner : nextRecipient,
    ];
    if (expected.some((value, index) => value !== signals[5 + index])) {
      throw new RangeError("Proof inputs or leg ordering do not match the vault transition.");
    }
    return { a: g1(proof.pi_a), b: g2(proof.pi_b), c: g1(proof.pi_c), bindingTag: signals[0] };
  });
  return encodeAbiParameters(proofPayload, [t, legs]);
}
