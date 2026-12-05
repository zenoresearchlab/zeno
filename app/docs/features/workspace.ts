import type { FeatureGuide } from "./guide-types";

export const workspaceFeatures: FeatureGuide[] = [
  {
    id: "overview",
    route: "/dashboard",
    icon: "overview",
    name: "Overview",
    status: "Wallet workspace",
    purpose: "Check service availability and recent activity for the wallet you signed in with.",
    steps: [
      "Connect a browser wallet on a supported network and sign the challenge for this site.",
      "Review the Engine and Gateway status before starting a computation or sending a message.",
      "Open an activity entry to inspect the request, execution, or deployment behind it.",
    ],
  },
  {
    id: "engine",
    aliases: ["compute", "proofs", "receipts", "playground"],
    route: "/dashboard/engine",
    icon: "engine",
    name: "ZENO Engine",
    status: "Experimental BFV",
    purpose: "Perform one exact arithmetic operation on two encrypted inputs. The decryption key stays in the browser tab.",
    steps: [
      "Enter two whole numbers between 0 and 255, then select addition, subtraction, or multiplication.",
      "Select Execute Encrypted Computation. Review the execution ID, output reference, and evaluation time.",
      "Choose Decrypt Result to read the answer. Open the execution and ciphertext views to inspect stored metadata.",
    ],
    note: "Decrypt in the original tab before reloading, disconnecting or closing it. On Vercel the inputs and result expire 24 hours after registration.",
  },
];
