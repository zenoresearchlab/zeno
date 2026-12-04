import { randomBytes } from "node:crypto";
import { poseidon7, poseidon10 } from "poseidon-lite";
import { isAddress } from "viem";

const field = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const uint256Limit = 1n << 256n;
const limbMask = (1n << 128n) - 1n;
const zeroRef = "0x" + "0".repeat(64);

function integer(value, limit, label) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new Error(`${label} must be an exact integer.`);
  }
  if (typeof value !== "bigint" && typeof value !== "number"
      && !(typeof value === "string" && /^(0|[1-9][0-9]*|0x[0-9a-f]+)$/i.test(value))) {
    throw new Error(`${label} must be an unsigned integer.`);
  }
  const n = BigInt(value);
  if (n < 0n || n >= limit) throw new Error(`${label} is out of range.`);
  return n;
}

function bytes32(value, label) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} must be a 32-byte hex string.`);
  }
  return value.toLowerCase();
}

function address(value, label) {
  if (typeof value !== "string" || !isAddress(value) || BigInt(value) === 0n) {
    throw new Error(`${label} must be a nonzero EVM address.`);
  }
  return BigInt(value);
}

function positive(value, limit, label) {
  const n = integer(value, limit, label);
  if (n === 0n) throw new Error(`${label} must be positive.`);
  return n;
}

function ref(value) {
  if (value === 0n) throw new Error("Commitment collided with the empty-state sentinel. Generate a new salt.");
  return "0x" + value.toString(16).padStart(64, "0");
}

function canonicalRef(value, label) {
  const identifier = bytes32(value, label);
  integer(identifier, field, label);
  return identifier;
}

export function split256(value) {
  const n = integer(value, uint256Limit, "uint256");
  return [n >> 128n, n & limbMask];
}

export function randomSalt() {
  // Restrict to 254 bits first, then reject outside the field. Every nonzero
  // scalar has exactly the same probability, without a modulo bias.
  for (;;) {
    const bytes = randomBytes(32);
    bytes[0] &= 0x3f;
    const salt = BigInt("0x" + bytes.toString("hex"));
    if (salt !== 0n && salt < field) return salt;
  }
}

export function balanceRef({ domain, holder, value, salt }) {
  const [domainHi, domainLo] = split256(bytes32(domain, "domain"));
  const [valueHi, valueLo] = split256(value);
  return ref(poseidon7([1n, domainHi, domainLo, address(holder, "holder"), valueHi, valueLo,
    positive(salt, field, "balance salt")]));
}

export function amountRef({ domain, sender, recipient, nonce, value, salt }) {
  const [domainHi, domainLo] = split256(bytes32(domain, "domain"));
  const senderId = address(sender, "sender");
  const recipientId = address(recipient, "recipient");
  if (senderId === recipientId) throw new Error("Transfer wallets must be distinct.");
  const [nonceHi, nonceLo] = split256(positive(bytes32(nonce, "nonce"), uint256Limit, "nonce"));
  const [amountHi, amountLo] = split256(positive(value, uint256Limit, "amount"));
  return ref(poseidon10([2n, domainHi, domainLo, senderId, recipientId, nonceHi, nonceLo,
    amountHi, amountLo, positive(salt, field, "amount salt")]));
}

// The caller obtains the statement digest from the verified vault or independently
// computes its EIP-712 transcript. The Solidity adapter checks that same digest.
// This function accepts only the selected holder's private balance openings.
export function makeWitness({ domain, statement, transition, leg, oldValue, oldSalt, newValue, newSalt, amount, amountSalt = 0n }) {
  const [domainHi, domainLo] = split256(bytes32(domain, "domain"));
  const [statementHi, statementLo] = split256(bytes32(statement, "statement"));
  const role = integer(leg, 4n, "leg");
  const isTransfer = role === 1n || role === 2n;
  const isDebit = role === 1n || role === 3n;
  const expectedKind = isTransfer ? 1n : role === 0n ? 0n : 2n;
  if (integer(transition.kind, 3n, "kind") !== expectedKind) throw new Error("Operation and proof leg differ.");
  const sender = address(transition.owner, "owner");
  const recipient = address(transition.recipient, "recipient");
  if ((sender !== recipient) !== isTransfer) throw new Error("Invalid recipient for this operation.");
  const [nonceHi, nonceLo] = split256(positive(bytes32(transition.nonce, "nonce"), uint256Limit, "nonce"));
  const delta = positive(amount, uint256Limit, "amount");
  const publicAmount = integer(transition.publicAmount, uint256Limit, "public amount");
  if (publicAmount !== (isTransfer ? 0n : delta)) throw new Error("Public amount is inconsistent with this operation.");

  const amountBlinding = integer(amountSalt, field, "amount salt");
  const amountCommitment = canonicalRef(transition.amountCommitment, "amount commitment");
  if (isTransfer) {
    const claim = amountRef({
      domain, sender: transition.owner, recipient: transition.recipient,
      nonce: transition.nonce, value: delta, salt: amountBlinding,
    });
    if (claim !== amountCommitment) throw new Error("Transfer amount opening does not match.");
  } else if (amountBlinding !== 0n || amountCommitment !== zeroRef) {
    throw new Error("A public operation must have empty transfer commitment and salt.");
  }

  const previousOwner = canonicalRef(transition.previousOwner, "previous owner balance");
  const nextOwner = canonicalRef(transition.nextOwner, "next owner balance");
  const previousRecipient = canonicalRef(transition.previousRecipient, "previous recipient balance");
  const nextRecipient = canonicalRef(transition.nextRecipient, "next recipient balance");
  if (nextOwner === zeroRef || nextOwner === previousOwner) throw new Error("Owner needs a fresh commitment.");
  if (isTransfer) {
    if (nextRecipient === zeroRef || nextRecipient === previousRecipient) throw new Error("Recipient needs a fresh commitment.");
  } else if (previousRecipient !== zeroRef || nextRecipient !== zeroRef) {
    throw new Error("A public operation must have empty recipient state fields.");
  }

  const previous = role === 2n ? previousRecipient : previousOwner;
  const next = role === 2n ? nextRecipient : nextOwner;
  const holder = role === 2n ? transition.recipient : transition.owner;
  const oldBalance = integer(oldValue, uint256Limit, "previous balance");
  const newBalance = integer(newValue, uint256Limit, "new balance");
  const oldBlinding = integer(oldSalt, field, "old salt");
  const newBlinding = positive(newSalt, field, "new salt");
  if (newBlinding === oldBlinding) throw new Error("A new balance needs a fresh blinding.");
  if (previous === zeroRef) {
    if (oldBalance !== 0n || oldBlinding !== 0n) throw new Error("Initial balance and blinding must both be zero.");
  } else if (previous !== balanceRef({ domain, holder, value: oldBalance, salt: oldBlinding })) {
    throw new Error("Previous balance opening does not match.");
  }
  if (newBalance !== (isDebit ? oldBalance - delta : oldBalance + delta)) {
    throw new Error("The two balances and the amount do not conserve value.");
  }
  if (next !== balanceRef({ domain, holder, value: newBalance, salt: newBlinding })) {
    throw new Error("New balance opening does not match.");
  }
  const [publicAmountHi, publicAmountLo] = split256(publicAmount);
  const [oldHi, oldLo] = split256(oldBalance);
  const [newHi, newLo] = split256(newBalance);
  const [amountHi, amountLo] = split256(delta);
  const signals = {
    domainHi, domainLo, statementHi, statementLo, leg: role, sender, recipient, nonceHi, nonceLo,
    publicAmountHi, publicAmountLo, amountCommitment: BigInt(amountCommitment),
    previous: BigInt(previous), next: BigInt(next), oldHi, oldLo, oldSalt: oldBlinding,
    newHi, newLo, newSalt: newBlinding, amountHi, amountLo, amountSalt: amountBlinding,
  };
  return Object.fromEntries(Object.entries(signals).map(([name, value]) => [name, value.toString(10)]));
}
