import { connection } from "next/server";
import { networks } from "@/lib/dashboard/network";
import { DocTable } from "../portal/elements";

export async function DeploymentChecks() {
  await connection();
  const { inspectWorkspace } = await import("@/lib/protocol/public-status");
  const { checkedAt, walletSignIn, engine, mockUsdcTestnet, usdgMainnet } = await inspectWorkspace();

  let testnet = "The service could not verify the Testnet installation.";
  if (mockUsdcTestnet.status === "not-configured") testnet = "The Testnet asset installation is not configured.";
  if (mockUsdcTestnet.status === "verified-installation") {
    if (mockUsdcTestnet.admission === "exit-only") testnet = "Verified installation. Admission is limited to exits.";
    else if (BigInt(mockUsdcTestnet.maxShieldUnits) === BigInt(0)) testnet = "Verified installation. The deposit limit is zero, so new Shield requests are unavailable.";
    else if (mockUsdcTestnet.walletAccess === "restricted") testnet = "Verified installation. The operator restricts wallet access.";
    else testnet = "Verified installation with public wallet admission. Sign in to check settlement availability.";
  }

  let mainnet = "The service could not verify the USDG vault on Mainnet.";
  if (usdgMainnet.status === "not-configured") mainnet = "The Mainnet USDG vault is not configured. Deposits are unavailable.";
  if (usdgMainnet.status === "verified-installation") {
    mainnet = usdgMainnet.issuerPaused || usdgMainnet.admissionsPaused
      ? "Verified vault. New deposits are paused."
      : "Verified vault. New deposit requests are open, subject to the vault’s exposure cap.";
  }

  return <>
    <DocTable headers={["Service", "Deployment check"]} rows={[
      ["Wallet sign-in", walletSignIn.sessionStorage === "writable"
        ? "The session store is accepting writes. Open the App to sign a wallet challenge."
        : "The service could not verify the session store. Sign-in may be unavailable."],
      ["BFV Engine", <span key="engine">{engine.evaluator === "loaded"
        ? "The encrypted evaluator loaded." : "The encrypted evaluator is unavailable."} {engine.storage === "readable"
        ? "The Engine can read its execution store." : "The execution store is unavailable."} {engine.evaluator === "loaded" &&
        engine.storage === "readable" && walletSignIn.sessionStorage === "writable" && <a href={engine.app}>Open the Engine</a>}</span>],
      ["Mock USDC · Robinhood Testnet", <span key="testnet">{testnet} {mockUsdcTestnet.status === "verified-installation" && <a href={`${networks.testnet.explorer}/tx/${mockUsdcTestnet.deploymentTx}`}>View the deployment transaction</a>}</span>],
      ["Native USDG · Robinhood Mainnet", <span key="mainnet">{mainnet} {usdgMainnet.status === "verified-installation" && <a href={`${networks.mainnet.explorer}/address/${usdgMainnet.vault}`}>View the verified vault</a>}</span>],
    ]}/>
    <p>Checked <time dateTime={checkedAt}>{checkedAt.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}</time>.</p>
  </>;
}
