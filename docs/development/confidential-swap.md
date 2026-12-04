# Confidential Swap

**Status: Planned.** ZENO supports a mock USDC ledger and confidential transfers. An exchange requires two independently backed assets, liquidity in both, a sound way to enforce the price, and atomic settlement of both legs. The repository's asset entry points are Shield, Send, Bridge and Unshield. There is no executable Swap operation, quote service or liquidity pool.

## First design to evaluate

Start with one funded market maker on one local network and a pair of registered mock assets. A request-for-quote model gives the trader a fixed price and bounded fill size. The maker can cap inventory and quote lifetime. This avoids exposing a public reserve-price curve and limits the first accounting problem to the trader, maker and fee recipient. Keep cross-chain movement as a separate operation before or after a completed swap. A multi-chain swap would also require an explicit cross-chain atomicity and recovery protocol.

The proposed maker would know the pair, requested input and its quote. Decide whether the maker is an authorized recipient of that input before sending a quote request. Independently declare who can see the filled amounts, fee and failure reason. A later encrypted-pricing design would require measured fixed-width multiplication, division/rounding, comparison, conditional selection and controlled disclosure.

## Settlement contract and recovery requirements

1. **Register both assets.** Pin each deployment, chain, custody endpoint, underlying token, unit scale, cryptographic profile, key epoch and exposure ceiling. Prove that deposits and redemptions conserve each token's backing. Carry integer base units through quote generation and execution. Converting assets with different decimals needs an explicit fixed-point numerator, denominator, rounding direction and overflow bounds.
2. **Fund the maker and bind the quote.** Reserve inventory or recheck the maker's available balance at settlement. Sign an expiring quote over the domain, both deployment and asset IDs, maker, authorized trader, recipient, encrypted input and output references, minimum net output, fee, expiry and one-use nonce. Bind the trader's authorization to this exact quote. A repeated or expired quote must never reserve funds twice.
3. **Check constraints before changing state.** Verify both authorizations, a compatible key context for each leg, previous balance commitments and available liquidity. Bind any cross-asset price comparison to both contexts through a reviewed protocol. Verify sufficient input, the exact quoted fill, fee, nonnegative reserves and the trader's minimum output after fees. Reject zero or ambiguous rounded outputs. Any opening by a trusted party must be authorized and visible in the privacy model.
4. **Commit atomically.** Consume the nonce and update the trader, maker and fee recipient balances in a single verified state transition for both assets. For each asset, the sum of debits equals the sum of credits. Swapping does not change its issued supply or canonical backing. Account separately for any reserved maker inventory. An initial implementation should use full fills and deterministic fee rounding. Partial fills need their own proportional fee and nonce rules.
5. **Recover by request ID.** After a timeout or operator restart, check the finalized outcome before retrying. Release an expired reservation only if the swap has not settled. A revert leaves balances, fees and nonce consumption unchanged. Resolve competing fills against the current commitments. A completed swap can return its original receipt when retried.

An ERC-7984 token exposes confidential balance and amount handles, scoped operator permissions and transfer semantics. These are useful interoperability references for the registry and account model. The specification is a draft. OpenZeppelin's implementation resolves and operates on handles using Zama's FHEVM. ZENO uses authenticated SEAL BFV records and a different authorization model. An adapter or conformance claim needs an independently validated translation for handles, access rights, transferred amounts, callbacks and atomicity. [ERC-7984 specification](https://eips.ethereum.org/EIPS/eip-7984) · [OpenZeppelin confidential token contracts](https://docs.openzeppelin.com/confidential-contracts/api/token)

## What observers may learn

| Observer | Visible information or inference | Design question |
| --- | --- | --- |
| Trader and quoting maker | Pair, direction, quote terms, expiry and timing. Repeated quote requests can reveal price limits or size. | Specify access per field, retention limits and rate limits. Authenticate the quote channel. |
| Public chain observers | Endpoint addresses, participation, ordering, timings, event sizes, errors and public deposits/redemptions. Distinctive amounts at the custody boundary may identify a trade. | Use one settlement format, opaque references, and minimal event metadata. Evaluate linkage across Shield, Swap, Bridge and Unshield. |
| Liquidity providers and price observers | Quotes, reserve changes and withdrawals can reveal order sizes even if the settlement amount is encrypted. A conventional public DEX would also expose calldata, token transfers or pool changes. | Model inference from repeated quotes, public prices and thin liquidity before advertising any confidentiality guarantee. |
| Operator, KMS and storage hosts | The current trusted KMS observes amounts during admission and balance refresh. The operator can link requests with accounts and time. | Test that logs, error reporting and metrics exclude confidential units. State who is trusted for amounts and settlement correctness. |

## Requirements before a local mock prototype

- Exercise two allowlisted mock tokens with independent custody, decimals, commitment namespaces and recovery. Reconcile escrow, issued units, pending operations and amounts in transit separately per asset.
- Complete confidential transfer and bidirectional bridge acceptance tests, including refunds versus destination credits and recovery after interruption. A single-chain swap needs a consistent starting balance on its execution network.
- Validate price and fee arithmetic against exact integer reference vectors. Include minimum-net-output failures, decimal differences, boundary values, depleted reserves, concurrent fills, expiry and stale commitments.
- Demonstrate atomic updates, authorization and conservation under retries, simulated process loss and rejected transitions. Confirm that neither a failed quote nor a failed settlement consumes funds.
- Review disclosure, role privileges and administrative recovery. Confirm that the UI, SDK, events and telemetry expose only the approved fields. Require a separate review and authorization for any public deployment.

The current single mock asset, trusted refresh process and absence of atomic cross-asset settlement leave these prerequisites open. Swap remains outside application navigation and executable SDK operations. [Asset accounting](../confidential-assets.md) · [Key custody and runtime limits](../security/post-quantum-architecture.md)
