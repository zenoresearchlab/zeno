# USDG balance proofs

This directory contains the development prover and Solidity verifier for the single-chain Robinhood USDG vault candidate. Each holder proves a balance change locally. The vault checks the proof before updating its commitments or releasing USDG. The App enables its USDG vault operations when a verified deployment is configured. [Vault and deployment status](../../docs/robinhood-deployment.md#native-usdg-vault)

## Run the development workflow

From the repository root, use Node.js 24, Solidity 0.8.28 (commit `7893614a`) and Foundry Anvil on your PATH. You can select a local Solidity binary with `SOLC`. The setup generates one set of disposable parameters for all the commands below.

```sh
npm ci
npm ci --prefix proofs/usdg
proof_dir="$(mktemp -d)/usdg"
node proofs/usdg/setup.mjs "$proof_dir"
node proofs/usdg/compile-verifier.mjs "$proof_dir"
node proofs/usdg/relation.test.mjs "$proof_dir"
npm run test:usdg:proofs -- "$proof_dir"
```

Setup requires a new output directory. It compiles the circuit and WASM, generates and verifies both Groth16 setup phases, exports the verification key and Solidity source, and records artifact hashes in `manifest.json`. The Solidity build writes `verifier.json` with its ABI, creation bytecode, runtime and runtime code hash. Each setup produces a different key and verifier runtime. Use the same artifact directory for proving and verification.

The circuit tests exercise valid and invalid private inputs against the compiled WASM. The integration test deploys the fixed-key verifier and the vault on a fresh loopback Anvil chain. One wallet shields 10.000003 test units and sends 2.000001 to another wallet. Both holders redeem during a pause. The test checks token balances and liabilities down to the last base unit, as well as altered proofs, missing or swapped transfer legs, stale state and reuse against another vault. Anvil supplies a six-decimal token fixture at the USDG address. This test requires no live RPC, wallet keys or USDG.

## Holder workflow

For App imports, use the local companion to prepare Shield, recipient approvals, two-party transfers and Unshield. It writes the previous and next openings to a private recovery file before releasing the corresponding packet. [Holder commands and recovery](../../docs/usdg-holder.md)

1. Read `domainSeparator()` and each current `balanceRef(holder)` from the intended vault. Use the complete public `Transition` tuple from the vault ABI. A new holder has a zero reference, value and salt. An existing holder needs the value and secret salt for their current reference.
2. Generate a fresh balance salt with `randomSalt()` and compute the next reference with `balanceRef({domain, holder, value, salt})`. For a transfer, the two participants privately agree on the amount and its fresh salt. They compute `amountRef({domain, sender, recipient, nonce, value, salt})` and exchange their **public** next references. Each keeps their own balance values and salts. The repository supplies the proof primitives. The companion saves each holder’s openings locally. The participants choose an authenticated private channel for the payment offer.
3. Each holder checks both addresses, the amount, the current state and the vault’s `statementHash(transition)`. Persist the new opening and its statement before signing. Keep the previous opening until the transition is finalized. If another transfer settles first, read the current references again and prepare a new statement.
4. Each holder runs the prover on their device. The CLI accepts private JSON on stdin and returns only `{proof, publicSignals}` on stdout. Use exact decimal strings for integer values in JSON. The input fields are `domain`, `statement` (optional cross-check), `transition`, `leg`, `oldValue`, `oldSalt`, `newValue`, `newSalt`, `amount` and `amountSalt`. Amounts are in base units. For Shield and Unshield, `amountSalt` is zero. Use a trusted local artifact set. Feed input from the wallet process, or set `HOLDER_INPUT_FILE` to an owner-readable file outside the repository.

   ```sh
   node proofs/usdg/holder.mjs "$proof_dir" < "$HOLDER_INPUT_FILE" > public-leg.json
   ```

5. The sender uses `encodeVaultProof(transition, legProofs)` from `encoding.mjs` to prepare calldata. For a transfer, pass the sender’s proof first and the receiver’s second. The recipient authorizes the checked statement with `setIncomingApproval(statement, true)` before the sender calls `execute(transition, encodedProof)`. Shield first requires a matching pending deposit. Unshield pays the submitting holder.

| Operation | Required legs | Balance equation |
| --- | --- | --- |
| Shield | 0, holder | Previous + public deposit = next |
| Transfer | 1, sender and 2, recipient | Sender debits and recipient credits the same positive private amount |
| Unshield | 3, holder | Next + public withdrawal = previous |

The integration test contains executable calls to the holder CLI, both sides of a transfer and the vault. [Two-wallet example](roundtrip.mjs)

## What the verifier checks

The circuit represents a uint256 as two unsigned 128-bit limbs, high first. Bounded addition and a one-bit carry enforce the balance equation without field wraparound. Each nonempty balance uses a canonical BN254 scalar commitment and a nonzero salt. Each update requires a different salt from the old one. A holder who spends their full balance retains an opening for a **committed zero**.

| Value | Poseidon inputs in order |
| --- | --- |
| Balance reference | `1, domainHi, domainLo, holder, valueHi, valueLo, balanceSalt` |
| Private amount reference | `2, domainHi, domainLo, sender, recipient, nonceHi, nonceLo, amountHi, amountLo, amountSalt` |
| Public binding tag | `3, statementHi, statementLo, leg, newBalanceSalt` |

Each leg exposes 15 public signals in this order.

```text
bindingTag, domainHi, domainLo, statementHi, statementLo, leg,
sender, recipient, nonceHi, nonceLo, publicAmountHi, publicAmountLo,
amountCommitment, previous, next
```

The Solidity adapter recomputes the vault’s full EIP-712 statement and derives the public inputs from the transition, the leg role and the calling vault’s domain. Both transfer proofs must use the same amount commitment. The contract embeds the fixed verification key and uses the EVM pairing precompile. A public deposit or redemption reveals its value. Transfer calldata exposes the participants, timing, commitments and proofs. Observers may infer amounts from public flows. [Circuit](circuits/transition.circom) · [Solidity adapter](RobinhoodUsdGTransitionVerifier.sol) · [Vault](../../contracts/RobinhoodUsdGVerificationVault.sol)

## Production parameters and recovery

The included single-machine setup is for development. For production, independently review the circuit and vault, verify both multiparty ceremony transcripts, and check the final proving key against the reviewed circuit. Rebuild the WASM and Solidity verifier from the reviewed source and parameters. Pin the approved release hashes in the wallet and the verifier runtime hash in the vault. Holders need tested backup and restore for their private openings. A wallet signature or a public commitment cannot recover a lost salt.

When participants have published the prepared Powers of Tau file and final circuit-specific proving key, set `PTAU_FILE` and `FINAL_ZKEY_FILE` to their local paths. Compare their hashes with the participants’ published records. Run the verifier build on a separate machine from the reviewed checkout.

```sh
release_dir="$(mktemp -d)/usdg"
node proofs/usdg/setup.mjs "$release_dir" --verify-ceremony "$PTAU_FILE" "$FINAL_ZKEY_FILE"
node proofs/usdg/compile-verifier.mjs "$release_dir"
node proofs/usdg/relation.test.mjs "$release_dir"
npm run test:usdg:proofs -- "$release_dir"
```

This mode recompiles the circuit, verifies the supplied files and exports the matching verification key and Solidity source. Its manifest records artifact hashes under `supplied-ceremony`. The profile records the origin of the inputs. Independent participants and their published records establish the provenance of a production ceremony. Importing the development files reproduces the development verifier.

These proofs cover USDG balance arithmetic. The BFV Engine has a separate execution model. Groth16 on BN254 uses classical cryptographic assumptions. Historical issuer checks, a designated guardian and exposure cap, and a verified mainnet installation are still needed for a real-value release. [Deployment runbook](../../docs/robinhood-deployment.md) · [Groth16 tooling and ceremonies](https://github.com/iden3/snarkjs) · [EIP-712](https://eips.ethereum.org/EIPS/eip-712)
