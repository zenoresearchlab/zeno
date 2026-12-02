import source from "./source.json";

const header = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.28;\n\n";
const relaySource =
  header +
  source.relay.slice(
    source.relay.indexOf("library MessageDomain"),
    source.relay.indexOf("contract SourceGateway"),
  ) +
  source.relay.slice(
    source.relay.indexOf("contract CrossChainReceiver"),
    source.relay.indexOf("/// An operator-attested"),
  );
export const templates = [
  {
    kind: "CrossChainReceiver",
    name: "Cross-chain Receiver",
    state: "Local testnet",
    description:
      "Accepts messages committed by the configured source gateway. A trusted operator checks source finality and registers the encrypted result.",
    constructor: "source domain, source gateway, local relay operator",
    operations: "Receive an authenticated request, inspect its recipient and encrypted result digest.",
    instructions:
      "Connect to Local Destination. Review the route-supplied constructor values and sign a deployment. Paste the confirmed receiver address into Gateway on Local Source.",
    source: relaySource,
  },
  {
    kind: "EncryptedCounter",
    name: "Encrypted Counter",
    state: "Experimental · local testnet",
    description:
      "An operator-attested register of encrypted counter updates with stale-state and duplicate-update checks.",
    constructor: "owner wallet, trusted evaluator",
    operations: "Inspect encrypted state, change evaluator, publish an attested increment (evaluator only).",
    instructions:
      "Deploy on Local Destination. Read the current state, then authorize your wallet as evaluator to apply a registered Gateway addition. The first addition initializes the register. Later additions must consume the previous encrypted output.",
    source: header + source.relay.slice(source.relay.indexOf("contract EncryptedCounter")),
  },
  {
    kind: "ConfidentialToken",
    name: "Confidential Token",
    state: "Planned",
    description: "Interface design for encrypted balances and confidential transfers.",
    constructor: "Under design",
    operations: "Proposed encrypted balance lookup and transfer.",
    instructions:
      "Source preview only. Deployment requires encrypted balance validation, custody, and transfer enforcement.",
    source:
      header +
      source.planned.slice(
        source.planned.indexOf("interface IConfidentialTokenDesign"),
        source.planned.indexOf("interface ISealedBidAuctionDesign"),
      ),
  },
  {
    kind: "SealedBidAuction",
    name: "Sealed-bid Auction",
    state: "Planned",
    description: "Interface design for sealed bids and encrypted comparison.",
    constructor: "Under design",
    operations: "Proposed encrypted bid submission and comparison.",
    instructions:
      "Source preview only. Comparison support, bidder permissions, and settlement must be implemented before deployment.",
    source: header + source.planned.slice(source.planned.indexOf("interface ISealedBidAuctionDesign")),
  },
] as const;
