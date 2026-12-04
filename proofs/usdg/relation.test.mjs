import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { poseidon5 } from "poseidon-lite";
import { wtns } from "snarkjs";
import { amountRef, balanceRef, makeWitness, randomSalt, split256 } from "./openings.mjs";

if (!process.argv[2]) throw new Error("Usage: node proofs/usdg/relation.test.mjs ARTIFACT_DIRECTORY");
const wasm = await readFile(join(process.argv[2], "transition.wasm"));
const limb = 1n << 128n;
const max = (1n << 256n) - 1n;
const field = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const word = (value) => "0x" + value.toString(16).padStart(64, "0");
const zero = word(0n);
const domain = word(max - 1n);
const statement = word(max - 2n);
const nonce = word(limb + 19n);
const owner = "0x" + "01".repeat(20);
const recipient = "0x" + "02".repeat(20);

// Deterministic, published fixture values. The tests only write witnesses to memory.
const balance = (holder, value, salt) => balanceRef({ domain, holder, value, salt });

function publicInput(leg, oldValue, oldSalt, amount) {
  const newValue = leg === 0 ? oldValue + amount : oldValue - amount;
  const newSalt = 101n;
  return {
    domain, statement, leg, oldValue, oldSalt, newValue, newSalt, amount,
    transition: {
      kind: leg === 0 ? 0 : 2, owner, recipient: owner, nonce, publicAmount: amount,
      amountCommitment: zero, previousOwner: oldSalt === 0n ? zero : balance(owner, oldValue, oldSalt),
      nextOwner: balance(owner, newValue, newSalt), previousRecipient: zero, nextRecipient: zero,
    },
  };
}

function transferInput(leg) {
  const amount = 7n;
  const amountSalt = 201n;
  const transition = {
    kind: 1, owner, recipient, nonce, publicAmount: 0n,
    amountCommitment: amountRef({ domain, sender: owner, recipient, nonce, value: amount, salt: amountSalt }),
    previousOwner: balance(owner, 11n, 41n), nextOwner: balance(owner, 4n, 42n),
    previousRecipient: balance(recipient, 5n, 51n), nextRecipient: balance(recipient, 12n, 52n),
  };
  const opening = leg === 1
    ? { oldValue: 11n, newValue: 4n, oldSalt: 41n, newSalt: 42n }
    : { oldValue: 5n, newValue: 12n, oldSalt: 51n, newSalt: 52n };
  return { domain, statement, transition, leg, amount, amountSalt, ...opening };
}

async function calculate(input) {
  const result = { type: "mem" };
  await wtns.calculate(input, wasm, result, { sanityCheck: true });
  return result;
}

async function publicSignals(input) {
  const values = await wtns.exportJson(await calculate(input));
  return values.slice(1, 16);
}

// Deliberately tamper after makeWitness so the circuit itself has to reject the assignment.
async function invalid(input, changes) {
  await assert.rejects(calculate({ ...input, ...changes }), /Assert Failed/i);
}

test("all four legs expose the 15 adapter signals in order and bind both digest limbs", async () => {
  const cases = [publicInput(0, 0n, 0n, max), transferInput(1), transferInput(2), publicInput(3, max, 41n, max)];
  const publicKeys = ["domainHi", "domainLo", "statementHi", "statementLo", "leg", "sender", "recipient",
    "nonceHi", "nonceLo", "publicAmountHi", "publicAmountLo", "amountCommitment", "previous", "next"];
  for (const example of cases) {
    const input = makeWitness(example);
    const tag = poseidon5([3n, input.statementHi, input.statementLo, input.leg, input.newSalt]);
    assert.deepEqual(await publicSignals(input), [tag, ...publicKeys.map((key) => BigInt(input[key]))]);
  }
  const input = makeWitness(cases[0]);
  const [tag] = await publicSignals(input);
  for (const digestLimb of ["statementHi", "statementLo"]) {
    const [otherTag] = await publicSignals({ ...input, [digestLimb]: "1" });
    assert.notEqual(tag, otherTag);
  }
});

test("credit and debit permit a low-limb carry or borrow, and a committed zero balance", async () => {
  for (const example of [publicInput(0, limb - 1n, 61n, 2n), publicInput(3, limb + 1n, 61n, 2n),
    publicInput(0, 0n, 61n, 3n)]) {
    await calculate(makeWitness(example));
  }
});

test("checked uint256 arithmetic rejects inflation, overflow, underflow and zero amounts", async () => {
  const credit = makeWitness(publicInput(0, max - 1n, 61n, 1n));
  await invalid(credit, { newHi: 0n, newLo: 0n, next: balance(owner, 0n, 101n), amountLo: 2n, publicAmountLo: 2n });
  const debit = makeWitness(publicInput(3, 1n, 61n, 1n));
  await invalid(debit, { newHi: limb - 1n, newLo: limb - 1n, next: balance(owner, max, 101n), amountLo: 2n, publicAmountLo: 2n });
  await invalid(debit, { newLo: 1n, next: balance(owner, 1n, 101n), amountLo: 0n, publicAmountLo: 0n });
  await invalid(debit, { newLo: 2n, next: balance(owner, 2n, 101n) });
  await invalid(credit, { publicAmountLo: 2n });
});

test("both transfer legs must use the same amount opening, participants, domain and nonce", async () => {
  for (const leg of [1, 2]) {
    const input = makeWitness(transferInput(leg));
    const holder = leg === 1 ? owner : recipient;
    const newValue = leg === 1 ? 5n : 11n;
    // Both fabricated balances correctly move six units, while the public commitment still opens to seven.
    await invalid(input, { amountLo: 6n, newLo: newValue, next: balance(holder, newValue, BigInt(input.newSalt)) });
    await invalid(input, { amountSalt: 202n });
    await invalid(input, { recipient: owner });
    await invalid(input, { domainLo: 2n });
    await invalid(input, { nonceHi: 4n });
    await invalid(input, { publicAmountLo: 7n });
    await invalid(input, { amountCommitment: 0n });
  }
});

test("empty and committed balances require exact holder openings and fresh nonzero salts", async () => {
  const empty = makeWitness(publicInput(0, 0n, 0n, 4n));
  await invalid(empty, { oldLo: 2n, newLo: 6n, next: balance(owner, 6n, 101n) });
  await invalid(empty, { oldSalt: 12n });
  const input = makeWitness(publicInput(3, 4n, 61n, 1n));
  await invalid(input, { oldSalt: 0n });
  await invalid(input, { oldSalt: 62n });
  await invalid(input, { newSalt: 61n, next: balance(owner, 3n, 61n) });
  await invalid(input, { newSalt: 0n });
  await invalid(input, { previous: balance(recipient, 4n, 61n) });
  await invalid(input, { next: balance(recipient, 3n, 101n) });
});

test("raw limbs, addresses and selectors have fixed widths and scopes", async () => {
  const input = makeWitness(publicInput(0, 0n, 0n, 4n));
  for (const key of ["domainHi", "domainLo", "statementHi", "statementLo", "nonceHi", "nonceLo", "publicAmountHi",
    "publicAmountLo", "oldHi", "oldLo", "newHi", "newLo", "amountHi", "amountLo"]) {
    await invalid(input, { [key]: limb });
  }
  await invalid(input, { sender: 1n << 160n, recipient: 1n << 160n });
  await invalid(input, { sender: 0n, recipient: 0n });
  await invalid(input, { recipient });
  await invalid(input, { nonceHi: 0n, nonceLo: 0n });
  await invalid(input, { amountSalt: 1n });
  await invalid(input, { leg: 4n });
});

test("the native boundary rejects noncanonical field encodings before WASM reduction", () => {
  const example = transferInput(1);
  const alias = word(BigInt(example.transition.amountCommitment) + field);
  assert.throws(() => makeWitness({ ...example, transition: { ...example.transition, amountCommitment: alias } }), /out of range/);
  assert.throws(() => makeWitness({ ...example, oldSalt: field + example.oldSalt }), /out of range/);
  assert.throws(() => makeWitness({ ...example, statement: "0x12" }), /32-byte/);
  assert.throws(() => split256(max + 1n), /out of range/);
  assert.throws(() => split256(Number.MAX_SAFE_INTEGER + 1), /exact integer/);
  assert.deepEqual(split256(max), [limb - 1n, limb - 1n]);
  for (let i = 0; i < 16; i++) {
    const salt = randomSalt();
    assert.ok(salt > 0n && salt < field);
  }
});
