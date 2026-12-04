# Local confidential asset settlement and recovery

The wallet authorizes its asset request on the source chain. The local operator can then settle the confirmed request even after the user closes the tab. For continuous processing, run the worker in another terminal beside the paired Anvil nodes and the website.

```sh
ZENO_LOCAL_CHAINS=1 npm run assets:relay
```

Use the same database, key directory, route manifest and local port settings as the website. The default paths are `.zeno/protocol.sqlite`, `.zeno/asset-keys` and `.zeno/local-route.json`. If custom settings live only in a Next.js environment file, export the corresponding settings in the worker's shell or use Node's `--env-file` option. For example, `ZENO_LOCAL_CHAINS=1 node --env-file=.env.local --import tsx scripts/assets-relay.ts` reads that file. The worker checks deployed bytecode, peers, canonical chain receipts and encrypted state commitments. Its development operator uses the trusted loopback node accounts and needs no wallet session.

Each batch checks up to eight records. At the start of a sweep the relay pins the highest request row, so new submissions cannot cause older pending requests to starve. It waits two seconds between pages and twenty seconds after a complete sweep. SQLite stores the cursor and a renewable lease. A replacement worker retries the same page after an interrupted lease expires. Run `ZENO_LOCAL_CHAINS=1 npm run assets:relay -- --once` to process one due batch, respecting the same schedule.

| State in Activity | Recovery |
| --- | --- |
| Awaiting wallet | Open the request and confirm it in the wallet. A confirmed source transaction can be found by request ID even when the browser failed to save its hash. |
| Pending | Check the source network and keep the worker running. The owner can cancel a pending request on the source contract. Cancelling a pending shield returns its escrow. |
| In transit | Restore the destination node, original deployment and operator, then allow the worker to retry or resume from Activity. The source debit is final. The destination uses the same message ID for every attempt and permits one credit. |
| Failed | Inspect the owner-visible error in Activity. For insufficient funds, the owner can cancel or fund the account and explicitly retry. The worker skips failed requests. |
| Completed or cancelled | The source receipt and any destination receipt identify the outcome. Rechecking a completed request does not change its balances. |

A lost database removes the preimages of on-chain ciphertext references. Lost KMS keys prevent decryption and further evaluation. Recovery requires backups of the matching SQLite data, key directory, manifest and both chain states. Preserve these together when testing restarts. Restarting the disposable Anvil bootstrap creates a different deployment. Its addresses alone cannot recover balances from an earlier run.

## Operating during an admission pause

Set `ZENO_ASSET_ADMISSION_MODE=exit-only` on the application to pause the preparation and quotation of new deposits, sends and outbound bridges. Set the same configuration on all application instances and restart them after an environment change. The SDK also checks the policy in the supplied snapshot before requesting a wallet signature. A satellite holder can still bridge back to their own address and unshield on the custody chain. The relay can finish previously accepted onchain requests. The owner can cancel an unsettled deposit and reclaim the escrow, including when the operator is unavailable.

`ZENO_ASSET_MAX_SHIELD_UNITS` controls the individual Shield limit in integer token units. An unknown admission mode selects exit-only. An invalid deposit limit sets the effective limit to zero. These controls govern application admission. The immutable contracts continue to accept valid direct transactions, including previously issued calldata. For a contract-enforced circuit breaker or a smaller hard global exposure limit, a reviewed new vault and migration would be required.

In Assets, expand **Public vault reserves** to see the canonical block, actual mock tokens held, issued backing, refundable deposits and surplus. Local reads use one confirmed block. Robinhood reads use one finalized block. When custody observations disagree or cannot be verified, the service withholds new transaction and settlement quotes. Inspect the verified vault and RPC before resuming. Cancellation of an owner's pending request follows its own checked path. Direct token donations appear as surplus and confer no confidential balance.

For operational review, `asset_disclosure_audit` records authorized API releases and changes to transfer grants with the actor, reader, network, deployment, timestamp and commitment. Balance reads identify the exact state. Transfer events identify the operation and record an applicable grant expiry. Recover this SQLite data alongside the ledger. It contains correlatable wallet metadata and is editable by a privileged host administrator. Direct administrative access to the key service lies outside this API log. Revocation stops subsequent authorized reads and leaves previously obtained information in the recipient's possession.
