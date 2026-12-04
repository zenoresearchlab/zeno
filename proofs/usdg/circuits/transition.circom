pragma circom 2.2.3;

include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/poseidon.circom";

// One holder proves one side. The Solidity adapter recomputes the vault statement,
// selects the leg and checks both transfer proofs against the same amount commitment.
template TransitionLeg() {
    signal output bindingTag;

    signal input domainHi;
    signal input domainLo;
    signal input statementHi;
    signal input statementLo;
    signal input leg;
    signal input sender;
    signal input recipient;
    signal input nonceHi;
    signal input nonceLo;
    signal input publicAmountHi;
    signal input publicAmountLo;
    signal input amountCommitment;
    signal input previous;
    signal input next;

    signal input oldHi;
    signal input oldLo;
    signal input oldSalt;
    signal input newHi;
    signal input newLo;
    signal input newSalt;
    signal input amountHi;
    signal input amountLo;
    signal input amountSalt;

    var base = 2**128;
    var limb[14] = [domainHi, domainLo, statementHi, statementLo, nonceHi, nonceLo,
        publicAmountHi, publicAmountLo, oldHi, oldLo, newHi, newLo, amountHi, amountLo];
    component limbBits[14];
    for (var i = 0; i < 14; i++) {
        limbBits[i] = Num2Bits(128);
        limbBits[i].in <== limb[i];
    }
    component senderBits = Num2Bits(160);
    senderBits.in <== sender;
    component recipientBits = Num2Bits(160);
    recipientBits.in <== recipient;
    component senderZero = IsZero();
    senderZero.in <== sender;
    senderZero.out === 0;
    component recipientZero = IsZero();
    recipientZero.in <== recipient;
    recipientZero.out === 0;
    component nonceZero = IsZero();
    nonceZero.in <== nonceHi + nonceLo;
    nonceZero.out === 0;

    // 0 Shield credit, 1 Transfer debit, 2 Transfer credit, 3 Unshield debit.
    component role = Num2Bits(2);
    role.in <== leg;
    signal debit <== role.out[0];
    signal transferCredit <== role.out[1] * (1 - debit);
    signal transferDebit <== (1 - role.out[1]) * debit;
    signal transfer <== transferCredit + transferDebit;
    signal holder <== sender + transferCredit * (recipient - sender);
    component sameHolder = IsZero();
    sameHolder.in <== sender - recipient;
    sameHolder.out === 1 - transfer;

    component amountZero = IsZero();
    amountZero.in <== amountHi + amountLo;
    amountZero.out === 0;
    publicAmountHi === (1 - transfer) * amountHi;
    publicAmountLo === (1 - transfer) * amountLo;
    component amountSaltZero = IsZero();
    amountSaltZero.in <== amountSalt;
    amountSaltZero.out === 1 - transfer;
    component amountRefZero = IsZero();
    amountRefZero.in <== amountCommitment;
    amountRefZero.out === 1 - transfer;

    component amountHash = Poseidon(10);
    amountHash.inputs <== [2, domainHi, domainLo, sender, recipient, nonceHi, nonceLo,
        amountHi, amountLo, amountSalt];
    amountCommitment === transfer * amountHash.out;

    // A zero reference is the vault's never-initialized state. A committed zero
    // balance, e.g. after full redemption, still has a nonzero salt and reference.
    component previousZero = IsZero();
    previousZero.in <== previous;
    component oldSaltZero = IsZero();
    oldSaltZero.in <== oldSalt;
    previousZero.out === oldSaltZero.out;
    previousZero.out * oldHi === 0;
    previousZero.out * oldLo === 0;

    component oldHash = Poseidon(7);
    oldHash.inputs <== [1, domainHi, domainLo, holder, oldHi, oldLo, oldSalt];
    previous === (1 - previousZero.out) * oldHash.out;

    component newSaltZero = IsZero();
    newSaltZero.in <== newSalt;
    newSaltZero.out === 0;
    component sameSalt = IsZero();
    sameSalt.in <== oldSalt - newSalt;
    sameSalt.out === 0;
    component newHash = Poseidon(7);
    newHash.inputs <== [1, domainHi, domainLo, holder, newHi, newLo, newSalt];
    next === newHash.out;
    component nextZero = IsZero();
    nextZero.in <== next;
    nextZero.out === 0;

    // Constrain smaller + amount = larger with a single boolean low-limb carry.
    // Each intermediate sum is < 2^129, safely below the BN254 scalar modulus.
    // No high-limb carry is allowed, including when a uint256 debit underflows.
    signal smallerLo <== oldLo + debit * (newLo - oldLo);
    signal smallerHi <== oldHi + debit * (newHi - oldHi);
    signal largerLo <== newLo + debit * (oldLo - newLo);
    signal largerHi <== newHi + debit * (oldHi - newHi);
    signal carry;
    carry <-- (smallerLo + amountLo) \ base;
    carry * (carry - 1) === 0;
    smallerLo + amountLo === largerLo + carry * base;
    smallerHi + amountHi + carry === largerHi;

    // The proof depends on both 128-bit halves of the vault's complete statement.
    // A new balance salt also separates the public binding tag from its commitment.
    component binding = Poseidon(5);
    binding.inputs <== [3, statementHi, statementLo, leg, newSalt];
    bindingTag <== binding.out;
}

component main {public [domainHi, domainLo, statementHi, statementLo, leg, sender,
    recipient, nonceHi, nonceLo, publicAmountHi, publicAmountLo, amountCommitment,
    previous, next]} = TransitionLeg();
