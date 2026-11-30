import type { FeatureGuide } from "./guide-types";

export const workspaceFeatures = [
  {
    id: "overview",
    route: "/app",
    name: "Overview",
    status: "Available",
    purpose: "Track computation jobs, proof simulations, and execution receipts for the selected network. The saved policy count includes policies from every network in this browser.",
    steps: [
      "Select “Run a computation” to try an example, or “Create a workflow” to define a privacy policy.",
      "Explore the Privacy engine diagram. Select FHE for an example of computing on encrypted data, ZKP for proving a statement, or MPC for computing across several participants.",
      "Select “Refresh” in Network status to check the connection and latest block. Recent activity shows up to five jobs on the selected network.",
    ],
  },
  {
    id: "engine",
    route: "/app/engine",
    name: "Privacy Engine",
    status: "Local configuration",
    purpose: "Define an operation, the inputs it accepts, and who should see the result. Policy preview explains the proposed backend and its security assumptions.",
    steps: [
      "For an addition example, select “Confidential computation” and “Addition”. Under Disclosure policy, choose “Public result permitted” to use sample data without entering a recipient address.",
      "Choose “Local educational simulation”, review the preview, and select “Create policy”. Saving the configuration generates its policy hash.",
      "In Saved policies, use “Edit” to change a policy or “Duplicate” to try a variation. Select “Export” to download its JSON or “Delete” to remove the local policy.",
    ],
    note: "A recipient address records who should receive the result. Cryptographic access control and on-chain registration are planned.",
  },
  {
    id: "compute",
    route: "/app/compute",
    name: "Compute",
    status: "Local simulation",
    purpose: "Try the arithmetic your application needs, such as adding a sample salary and bonus. Compute supports addition, subtraction, multiplication, comparison, and threshold checks. Use example numbers because the browser processes them in plaintext.",
    steps: [
      "Select “Addition” and leave Input A at 24 and Input B at 18. You can run this example without a wallet.",
      "To test a saved policy, select a compatible one under Privacy policy. Choose “Run simulation”, then “Reveal example result” to see 42.",
      "Choose “Inspect job” in Computation history to see the job ID and logs. Search for that ID in Execution Receipts to download the record.",
    ],
    note: "“Save draft” keeps your selected operation and policy. Input values and results stay in memory for the current session.",
  },
  {
    id: "proofs",
    route: "/app/proofs",
    name: "Proofs",
    status: "Local simulation",
    purpose: "Explore a statement about whether a number reaches a public threshold. The simulation records the threshold and whether the condition was met.",
    steps: [
      "Select the “Proof of threshold” template. Enter 25 as the example value and 18 as the threshold, then select “Generate simulated artifact”. The Artifact inspector shows “Condition met”.",
      "Select “Export simulation artifact” to download a JSON file containing the public threshold and outcome. The example input stays out of the export.",
      "Use “Import simulation JSON” to check the contents of an exported file against its SHA-256 checksum.",
    ],
    note: "Zero-knowledge proof generation, on-chain verification, and proofs of asset ownership are planned.",
  },
  {
    id: "receipts",
    route: "/app/receipts",
    name: "Execution Receipts",
    status: "Local records",
    purpose: "Find records from completed Compute and Proofs simulations. Each receipt links a job ID to its operation, execution time, network, and any policy hash used for the run.",
    steps: [
      "Select the network used for the simulation. Enter the job ID or receipt ID in Search receipts, or narrow the list by backend and status.",
      "Select “View details”, then “Verify record integrity” to compare the receipt metadata with its stored checksum.",
      "Select “Export JSON” to download the execution metadata. Input values and computation results stay out of the receipt.",
    ],
    note: "A matching checksum tells you that the metadata matches the stored digest. Checking the computation itself requires independent verification.",
  },
] satisfies FeatureGuide[];
