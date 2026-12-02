import type { FeatureGuide } from "./guide-types";

export const applicationFeatures: FeatureGuide[] = [
  {
    id: "gateway",
    aliases: ["assets", "payments"],
    route: "/dashboard/gateway",
    icon: "network",
    name: "ZENO Gateway",
    status: "Local EVM route",
    purpose: "Send a ciphertext commitment between two local networks and follow the confirmed transactions.",
    steps: [
      "With the local deployment running, authenticate on Local source (31337) using a wallet funded on that development chain.",
      "Choose Local destination (31338), select an encrypted message or computation, and enter your inputs. The recipient is your authenticated wallet.",
      "Review the transaction estimate, sign the source transaction, and follow the message in Activity. For a computation, decrypt in the originating tab after the destination registers the result.",
    ],
    note: "The local relay operator pays destination gas. Public-chain confidential routes remain a research objective.",
  },
  {
    id: "contracts",
    aliases: ["markets", "ai"],
    route: "/dashboard/contracts",
    icon: "docs",
    name: "ZENO Contracts",
    status: "Local deployments",
    purpose: "Deploy an encrypted counter or a cross-chain receiver and inspect its onchain configuration.",
    steps: [
      "Authenticate on Local destination with a funded development wallet. Open Templates and select a deployable contract.",
      "Review the source and transaction estimate, sign the deployment, then verify its receipt.",
      "Open My Contracts or the interaction view to inspect the registered address, deployment transaction, and contract state.",
    ],
    note: "The token and auction templates document proposed applications. Their deployment controls are unavailable.",
  },
];

export const developerFeatures: FeatureGuide[] = [
  {
    id: "sdk",
    aliases: ["api-keys", "documentation"],
    route: "/dashboard/sdk",
    icon: "compute",
    name: "ZENO SDK",
    status: "Repository client",
    purpose: "Integrate the same authenticated browser client used by the dashboard.",
    steps: [
      "Import connectProtocolClient from @/lib/sdk/client in a browser component. Initialize it after wallet sign-in.",
      "Use encrypt, execute, and decrypt for a direct Engine calculation.",
      "For a separate routed payload, check gateway availability, prepare the request, sign the source transaction, and resume it to verify progress.",
    ],
  },
];

export const settingsFeatures: FeatureGuide[] = [
  {
    id: "network",
    aliases: ["security", "preferences"],
    route: "/dashboard/settings",
    icon: "settings",
    name: "Wallet and networks",
    status: "Session settings",
    purpose: "Review your signed-in address, chain ID, session expiry, and network connections.",
    steps: [
      "Open Settings and check the wallet address and active chain ID.",
      "Use Check connections to refresh network availability.",
      "Choose Disconnect Wallet to clear the active session and discard the tab’s decryption key.",
    ],
  },
];
