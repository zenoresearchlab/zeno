import type { FeatureGuide } from "./guide-types";

export const applicationFeatures = [
  {
    id: "assets",
    route: "/app/assets",
    name: "Assets",
    status: "Public balances and local drafts",
    purpose: "Look up the public ETH balance of a connected wallet, or draft a confidential asset transfer for review.",
    steps: [
      "Select ETH and connect a wallet on the selected network. In Network settings, check the RPC connection. Return to Assets and select “Read public ETH balance” to retrieve the balance.",
      "To draft an operation, choose “Transfer”, “Shield”, or “Unshield”. Enter the recipient address and amount, select “Review planned configuration”, then select “Export local draft” to download the details.",
    ],
    note: "The balance visibility button hides the number on screen. USDG support and confidential transactions are planned.",
  },
  {
    id: "payments",
    route: "/app/payments",
    name: "Payments",
    status: "Local drafts",
    purpose: "Prepare a USDG payment or payment request and review who should be able to see its details.",
    steps: [
      "Choose “Send Payment” or “Request Payment” and enter the destination address and amount. You can add a reference, select a saved privacy policy, and set a disclosure preference.",
      "Select “Review planned payment” or “Review planned request”. Select “Export local draft” to download the draft as JSON.",
    ],
    note: "Funds stay in the wallet when you create a draft. Payment execution, invoices, payment links, and batch payments are planned.",
  },
  {
    id: "markets",
    route: "/app/markets",
    name: "Markets",
    status: "Specification preview",
    purpose: "Explore the proposed designs for sealed-bid auctions, confidential asset allocations, and private quote requests.",
    steps: [
      "Under Sealed-bid auctions, select “Explore auction specification”.",
      "Choose “Commit” to read how participants would commit to a bid, “Reveal” to see how bids would be disclosed, or “Settle” to review the requirements for allocating assets.",
    ],
    note: "Submitting bids will require a deployed market and an integrated auction contract.",
  },
  {
    id: "ai",
    route: "/app/ai",
    name: "Private AI",
    status: "Research",
    purpose: "Explore what it would take to run a model on encrypted inputs, analyze private data, or restrict an AI agent’s access.",
    steps: [
      "Under Workflow type, choose “Encrypted inference”, “Private analytics”, or “Confidential agent workflow”.",
      "Read the requirements below Model / runtime. They cover topics such as encrypted input formats and agent permissions. Execution requires a compatible model and runtime.",
    ],
  },
] satisfies FeatureGuide[];

export const developerFeatures = [
  {
    id: "playground",
    route: "/app/playground",
    name: "Playground",
    status: "Local simulation",
    purpose: "Try addition, a threshold check, or a joint average with example numbers. Explore how trust and disclosure requirements affect the suggested backend. A wallet is optional.",
    steps: [
      "Choose an operation and enter example values. Set Trust requirement and Output disclosure, then read the recommendation or the explanation of any conflict.",
      "Select “Run simulation”. If the result is hidden, select “Reveal example result”. Use “Reset example” to restore the defaults.",
    ],
    note: "The playground performs arithmetic in your browser using plaintext inputs. Use Compute or Proofs for a job history and receipts.",
  },
  {
    id: "api-keys",
    route: "/app/api-keys",
    name: "API Keys",
    status: "Planned",
    purpose: "Check whether your application can request API access. Key creation, permission management, and usage tracking depend on the planned API service.",
    steps: [
      "Select “Read the integration plan” to review the proposed service and a TypeScript example of the planned SDK.",
    ],
  },
  {
    id: "documentation",
    route: "/app/documentation",
    name: "Documentation",
    status: "Reference",
    purpose: "Use the dashboard’s developer reference to find out which tools you can use today and what future integrations require.",
    steps: [
      "Start with “Available in this workspace” to read about policies, simulations, receipts, wallets, and network reads.",
      "Read “Future integration boundaries” for backend requirements. Under “Proposed SDK experience”, use “Copy example” to copy the illustrative TypeScript code.",
    ],
    note: "The example illustrates the proposed interface for a future SDK package.",
  },
] satisfies FeatureGuide[];

export const settingsFeatures = [
  {
    id: "network",
    route: "/app/settings/network",
    name: "Network",
    status: "Network checks",
    purpose: "Check which blockchain your workspace uses and whether its RPC endpoint can read public data from that network.",
    steps: [
      "Choose a network in the workspace menu. Select “Check RPC connection” to verify the chain ID and read the latest block number. Use “Open block explorer” to inspect the network.",
      "If the connected wallet uses a different network, select “Switch wallet network” and review the request in your wallet.",
    ],
  },
  {
    id: "security",
    route: "/app/settings/security",
    name: "Security",
    status: "Reference",
    purpose: "See what the workspace retains in your browser and what a wallet connection or receipt integrity check establishes.",
    steps: [
      "Read “Inputs are ephemeral” to see how the workspace handles inputs and results during a simulation.",
      "Read “Local storage is not encrypted” for details about saved policies, job metadata, and receipts. Open Preferences to clear those records from the current browser.",
    ],
  },
  {
    id: "preferences",
    route: "/app/settings/preferences",
    name: "Preferences",
    status: "Local settings",
    purpose: "Change the dashboard theme and manage records in the current browser. History uses Central Indonesia Time (UTC+8). Exported timestamps use UTC.",
    steps: [
      "Choose “Light” or “Dark” under Workspace theme.",
      "Select “Export JSON” to download your saved policies, job metadata, and receipts. Simulation inputs and results stay in memory.",
      "To remove local records, export anything you want to keep, select “Clear local workspace”, and confirm.",
    ],
  },
] satisfies FeatureGuide[];
