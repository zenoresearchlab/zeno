# Using the USDG holder companion

The companion creates proofs on your computer for the single-chain USDG vault on Robinhood Chain Mainnet (4663). Your wallet submits the public files through the USDG workspace in ZENO App. The release requires a verified vault and its matching reviewed proof artifacts. The local development setup exercises the workflow with test tokens. [Deployment status](robinhood-deployment.md#native-usdg-vault) · [Proof artifacts and test commands](../proofs/usdg/README.md)

## Start a holder session

1. Use Node.js 24. From the repository root, install dependencies with `npm ci` and `npm ci --prefix proofs/usdg`. Set `companion="$PWD/proofs/usdg/companion.mjs"`. Set `proof_dir` to the absolute path of the trusted release directory containing `manifest.json`, `transition.wasm`, `final.zkey` and `vkey.json`. Verify the App’s published manifest SHA-256 against the independently reviewed release. The companion checks the manifest pin, its supplied-ceremony profile and every proving file it consumes. A ceremony profile alone does not establish the provenance of the parameters.
2. Work in a private folder on an encrypted disk, outside the repository and shared download folders. Each command takes a **new** output directory. On a POSIX filesystem the companion creates it with mode `0700` and its files with mode `0600`.
3. Open the USDG workspace under your wallet on chain 4663. Export the current holder context to `context.json` and verify the vault and holder addresses. The context contains `version` (1), `chainId` (4663), `vault`, `domain` from the vault's `domainSeparator()`, `holder`, the current `balanceRef` from `balanceRef(holder)`, and `artifactManifestSha256` from the reviewed release. Refresh the context after each on-chain balance change.
4. For a first operation with a zero reference, omit `--recovery`. For an existing commitment, supply the matching `recovery.private.json` from your encrypted backup. This also applies to a committed balance of zero after a full withdrawal.

To test on an isolated development chain, use the development artifact directory, omit the release pin from the fixture context, and pass `--development` to every command. The companion rejects this flag for a pinned App context.

The examples use display amounts, where `1.000001` is one USDG plus one base unit. Each participant runs their own commands on their own machine. You can inspect the current confidential balance locally with the command below. It prints the value in your terminal.

```sh
node "$companion" balance --context context.json --recovery last/recovery.private.json
```

## Shield and Unshield

For Shield, enter the USDG amount and select **Review deposit**. Set `deposit_nonce` to the 32-byte **Holder CLI nonce** in the review and use the exact display amount. Keep that review open while generating the proof and backing up your new opening. If the deposit was already submitted, use its recorded amount and nonce. For a first deposit of 10.000003 USDG, run the following command.

```sh
node "$companion" shield --context context.json --nonce "$deposit_nonce" \
  --amount 10.000003 --artifacts "$proof_dir" --out shield-01
```

The companion saves both openings in `shield-01/recovery.private.json` before creating `shield-01/execute.json`. Back up the recovery file. Review the wallet, vault, amount and nonce, then confirm the token approval if needed and the deposit request in the App. Once the matching deposit is confirmed, import **execute.json** and review the settlement before signing. A pending deposit can be cancelled in the App while it remains unsettled.

If you changed devices or cleared browser storage, open the **Refund** tab and select the transaction hash lookup. Enter the original deposit transaction hash from your wallet. Once the transaction is final, the App recovers the amount, nonce and request ID from the vault event and checks whether the deposit is still pending. A settled confidential balance also needs its private recovery file.

After settlement, export a fresh context. The same procedure redeems an amount to the holder's own wallet.

```sh
node "$companion" unshield --context context.json --recovery shield-01/recovery.private.json \
  --amount 1.5 --artifacts "$proof_dir" --out redeem-01
```

Back up the new recovery file and import `redeem-01/execute.json`. A complete withdrawal also produces a new opening. Keep it for future operations.

## Transfer between two wallets

1. **Sender.** Agree privately on the payment amount with the recipient, confirm their address, and export your current holder context. Set `recipient_wallet` to their address. The companion prompts for the private amount in USDG. It also accepts the amount on standard input for a local wallet integration.

   ```sh
   node "$companion" offer --context context.json --recovery last/recovery.private.json \
     --recipient "$recipient_wallet" --artifacts "$proof_dir" --out offer-01
   ```

   Back up `offer-01/recovery.private.json`. Send **only offer.private.json** to the intended recipient using an authenticated, end-to-end encrypted channel. This file discloses the payment amount and its salt to the recipient. Each participant retains their own balance opening.

2. **Recipient.** Export your own current context and independently confirm the sender address and payment amount. Set `sender_wallet` to the address you expect. Enter the agreed amount at the prompt. Include your current `--recovery FILE` if you already have a commitment.

   ```sh
   node "$companion" accept --context context.json --from "$sender_wallet" \
     --offer offer.private.json --artifacts "$proof_dir" --out credit-01
   ```

   Back up `credit-01/recovery.private.json`. Send **response.json** to the sender and import **approval.json** into the App with the receiving wallet. The approval binds the two addresses, the amount commitment and both proposed balances to the vault's statement. You can revoke an unused approval in the App.

3. **Sender.** Export your context again. Use the recovery from your offer and the recipient's response.

   ```sh
   node "$companion" finalize --context context.json --recovery offer-01/recovery.private.json \
     --response response.json --artifacts "$proof_dir" --out send-01
   ```

   The companion verifies the recipient's proof and binds it to your offer, then writes your final recovery and **execute.json**. Back up the recovery, wait for recipient approval and submit the execution file through the App. The transfer updates both balances in one transaction. The public approval, response and execution files contain commitments and participant addresses. The private offer contains the clear payment amount.

## Recover after a retry or interruption

Each recovery file contains the holder, vault, domain, previous balance opening and proposed next opening. The companion flushes the recovery file and its directory to disk before releasing a usable public packet or private offer. The files contain plaintext secret salts. Keep an encrypted backup you can restore independently of your proving device. The chain and the wallet key alone cannot reconstruct them.

After a failed, pending or finalized transaction, export a fresh context and run `balance` with the recovery file from that operation. The companion recomputes both commitments and selects whichever matches the vault. The previous opening remains usable after a failed or cancelled operation. Once finalized, the next opening becomes current. If a different operation settled first, use the backup for that operation and prepare a new statement. If proving was interrupted, keep the existing folder and rerun with a new output directory. A sender can rerun `finalize` using the original offer recovery and the same recipient response while the statement is current.

Upload only `execute.json` or `approval.json` to the corresponding App action. Keep `recovery.private.json` on the holder's device and encrypted backup. A counterparty receives only the designated offer or response file.
