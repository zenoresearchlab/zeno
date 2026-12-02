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
