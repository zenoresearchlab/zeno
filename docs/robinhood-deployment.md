# Deploy the Robinhood faucet asset

ZENO Assets supports a standalone mock portfolio on Robinhood Chain mainnet (4663) or Robinhood Chain Testnet (46630). Choose one network per application instance. The atomic installer creates a new six-decimal faucet token and its custody endpoint. The endpoint supports Shield, Send and Unshield. It has no remote peer. The two deployments have independent supplies and keys should be managed separately.

## Prepare the accounts

The deployment wallet pays for installation. The settlement operator signs subsequent encrypted state transitions and is fixed at deployment. For a single-wallet deployment, set both addresses to the same funded account and use wallet mode below. You can also use separate accounts. Each signing wallet needs ETH on the selected network for its transactions. The faucet token is available to users after deployment. Its faucet does not provide gas. [Network and RPC settings](https://docs.robinhood.com/chain/connecting/) · [Deploying a contract](https://docs.robinhood.com/chain/deploy-smart-contracts/)

Use Node.js 24 with project dependencies installed. The CLI reads exported environment variables. Set `ZENO_ROBINHOOD_RPC_URL` to your server-side provider if needed. Its chain ID and genesis must match the selected Robinhood network. On systems with slow IPv4/IPv6 fallback, this Node setting can help:

```sh
export NODE_OPTIONS='--network-family-autoselection-attempt-timeout=3000 --dns-result-order=ipv4first'
```

## Try the dashboard on testnet

1. Request test ETH for the deployment wallet on Robinhood Testnet (46630). The same address can act as settlement operator. Each user wallet also needs test ETH to submit requests. [Robinhood faucet](https://faucet.testnet.chain.robinhood.com/)
2. Set `DEPLOYER_ADDRESS` and `OPERATOR_ADDRESS` to the public addresses you chose. Run `npm run assets:robinhood -- wallet --chain 46630 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS"`. Review the installer in your wallet. Leave the CLI open to register the finalized deployment.
3. Start `npm run dev:testnet` and `npm run assets:relay:testnet` in separate terminals. The testnet launcher uses wallet-approved settlements, allows test wallets to participate, and defaults to a per-settlement cap of 0.0001 test ETH. To limit participants or change the cap, export `ZENO_ASSET_ALLOWED_WALLETS` or `ZENO_ASSET_OPERATOR_TX_BUDGET_WEI` in both shells. The ledger and key directory default to the testnet profile.
4. Open **ZENO App → Assets**, select **Testnet**, and claim mock USDC. Shield a small amount. Confirm its settlement from the operator wallet under **Activity**. Send part to a second test wallet, then unshield there. Each operation has a source transaction and a settlement transaction to check in the testnet explorer.

The dashboard header switches the wallet network and requests a fresh sign-in message for that chain. During this trial, Mainnet offers wallet and network inspection. Switching back to Testnet restores the testnet portfolio and requests.

## Review and install with a wallet

First set `DEPLOYER_ADDRESS` and `OPERATOR_ADDRESS` in your shell to the two chosen public addresses. Change `4663` to `46630` in these commands to target testnet. Run the read-only estimator:

```sh
npm run assets:robinhood -- plan --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --out /tmp/zeno-deployment-plan.json
```

The report includes the estimated gas, gas-price quote, wallet funding, data hash, and a maximum fee estimate using 20% gas-limit headroom. The output file includes the complete unsigned creation transaction. A new quote may differ as network fees change.

For MetaMask or another browser wallet, run:

```sh
npm run assets:robinhood -- wallet --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS"
```

Open the private loopback URL printed by the command in the browser containing the deployment wallet. Review the selected chain, accounts, gas and deployment hash, then click **Review in wallet**. Your wallet presents a zero-value contract creation transaction for approval. Confirm the destination network and fee there. The local review server verifies the wallet network and genesis and expires after 15 minutes. A changed account nonce, insufficient balance or increased gas requirement requires attention before signing.

The CLI and page display a transaction hash and a recovery command. Leave the CLI running: it waits for the deployment receipt and L2 finality, verifies the reviewed installation, then saves the corresponding manifest automatically. If the CLI exits, use `record` with the original hash after finalization. For example, with `DEPLOYMENT_TX` set to that hash:

```sh
npm run assets:robinhood -- record --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --tx "$DEPLOYMENT_TX"
```

Recording verifies the creation input, signer, chain identity, canonical receipt, finality, installed bytecode, operator and token binding. It writes `.zeno/robinhood-assets-4663.json` by default. If the result is still pending finality, retry the same hash. A different existing manifest is preserved. `--out PATH` lets you inspect a second deployment separately. Point the application at an alternate manifest using `ZENO_ROBINHOOD_ASSET_MANIFEST`.

## Externally signed deployments

A hardware or offline signer may use the unsigned plan. Sign the chain-protected zero-value creation data and the reviewed nonce and gas limits. Save the signed raw transaction in a local file. To broadcast it after review, set `SIGNED_TX_FILE` to that file and `FEE_BUDGET_WEI` to your total deployment fee ceiling in wei:

```sh
npm run assets:robinhood -- broadcast --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --signed "$SIGNED_TX_FILE" --max-fee-wei "$FEE_BUDGET_WEI"
```

The CLI checks the external signature, EIP-155 chain ID, factory creation data, operator, zero value, nonce, account balance and signed gas ceiling before submission. Repeating this command for already-submitted bytes reports their original hash. The same `record` workflow also accepts a creation transaction broadcast directly by your wallet.

## Activate the application

Select `ZENO_ASSET_NETWORK=robinhood-mainnet` or `robinhood-testnet` and use the manifest for that network. Configure `ZENO_ASSET_ALLOWED_WALLETS` with comma-separated public addresses for the participating accounts, including both sides of a Send. Set `ZENO_ASSET_OPERATOR_TX_BUDGET_WEI` to the maximum gas expense you approve for one settlement, in wei. Keep a separate database and KMS directory per stage. The website and relay must see the same profile, persistence and configuration.

**Wallet mode.** Set `ZENO_ASSET_OPERATOR_MODE=wallet`. The operator signs in on the pinned operator account and manually reviews each settlement in **ZENO App → Activity**. This mode needs its public address, gas and per-settlement budget. The signing key stays in the wallet. An operator running a single-wallet trial can connect that same address as a user, claim mock USDC, submit a Shield request and then approve its settlement. A transfer needs a second permitted recipient address. The relay can index finalized requests after the user's tab closes. Manual approval is required to advance each pending settlement.

**File mode.** Set `ZENO_ASSET_OPERATOR_MODE=file` for unattended settlement. Configure `ZENO_ASSET_OPERATOR_KEY_FILE` as an owner-only server file containing the matching operator’s private key. Configure `ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI` for the total daily service gas limit. A dedicated funded operator wallet helps keep its relay nonce and sponsor budget independent of other transactions. The allowlist and both fee limits apply when the service sponsors a settlement.

Start the website and `npm run assets:relay` with these settings. Open **ZENO App** on the configured network. Source requests and balance updates appear as confirmed after the corresponding L2 blocks reach finality.

If settlement pauses after a Shield deposit, open **Activity** with the depositing wallet on the source network. Select the pending request, choose **Review cancellation**, and confirm the gas fee in your wallet. A successful cancellation returns the full pending deposit in mock USDC, even if the operator is out of gas or your wallet has lost sponsorship. Activity shows the cancellation transaction once it reaches finality.

The KMS can read amounts during admission and state refresh. Confidential sends hide the amount from public calldata but expose participating accounts. Deposits and redemptions disclose the public token amount. The contract pins the faucet token by runtime code and cannot escrow a valuable third-party ERC-20. An operator outage can delay settlement; the sender may cancel a pending request on the source contract, including a deposited, uncredited shield. [Asset key management](assets-kms.md)

The standalone endpoint caps confirmed confidential issuance at 10,000 mock USDC. A shield request escrows its underlying immediately. Pending deposits do not reserve issuance slots, allowing the operator to settle other admitted requests in any order. If a request would exceed capacity, its wallet may cancel and reclaim the whole deposit or wait for redemption to free capacity. The separate local two-chain profile also reserves capacity for pending deposits to cover its in-flight bridge credits.
