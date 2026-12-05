import { isAddress, isHash, zeroAddress, zeroHash } from "viem";
import { readAssetAdmissionPolicy } from "../assets/admission-policy";
import { selectedPublicAssetChain } from "../assets/network-mode";
import { currentRobinhoodManifest } from "../assets/robinhood";
import { testnetBackendOrigin } from "../assets/testnet-backend";
import { getWorkspaceWalletStore } from "../auth/workspace-store";
import { hostedEngineStore } from "../engine/runtime-store";
import { getEngineAvailability } from "../engine/service";
import { getEngineOverview } from "../engine/store";
import { readSmallJson } from "../gateway/api";
import { resolveUsdgDeployment } from "../usdg/deployment";

export const statusHeaders = { "Cache-Control": "public, max-age=0, s-maxage=60" };

// Coalesce concurrent checks even when callers bypass the CDN with query strings.
function cachedProbe<T>(inspect: () => Promise<T>) {
  let value: Promise<T> | undefined;
  let expiresAt = 0;
  return () => {
    if (!value || Date.now() >= expiresAt) {
      expiresAt = Infinity;
      value = inspect().finally(() => { expiresAt = Date.now() + 60_000; });
    }
    return value;
  };
}

// RPC verification can span multiple finalized reads. Keep its underlying
// single-flight check running, but bound the wait for a public HTTP response.
async function withinDeadline<T>(inspection: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([inspection, new Promise<T>(resolve => {
      timer = setTimeout(() => resolve(fallback), 7000);
      timer.unref();
    })]);
  } finally { clearTimeout(timer); }
}

const testnet = { chainId: 46630 } as const;
const mainnet = { chainId: 4663 } as const;
type TestnetStatus = { chainId: 46630; status: "not-configured" | "unverified" } | {
  chainId: 46630; status: "verified-installation"; token: string; vault: string; deploymentTx: string;
  walletAccess: "public" | "restricted"; admission: "open" | "exit-only"; maxShieldUnits: string;
};

const verifyOperator = cachedProbe(async (): Promise<TestnetStatus> => {
  try {
    if (selectedPublicAssetChain() !== testnet.chainId)
      return { ...testnet, status: "not-configured" };
    const manifest = await currentRobinhoodManifest(testnet.chainId);
    const policy = readAssetAdmissionPolicy();
    return {
      ...testnet, status: "verified-installation", token: manifest.token, vault: manifest.endpoint,
      deploymentTx: manifest.deploymentTx,
      walletAccess: process.env.ZENO_ASSET_ALLOWED_WALLETS?.trim() === "*" ? "public" : "restricted",
      admission: policy.mode, maxShieldUnits: policy.maxShieldUnits,
    };
  } catch { return { ...testnet, status: "unverified" }; }
});

export function inspectOperator() {
  return withinDeadline(verifyOperator(), { ...testnet, status: "unverified" });
}

async function inspectTestnet(): Promise<TestnetStatus> {
  const configured = process.env.ZENO_TESTNET_ASSET_BACKEND_ORIGIN?.trim();
  if (!configured) return inspectOperator();
  try {
    const url = testnetBackendOrigin(configured);
    url.pathname = "/api/status/operator";
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error();
    const data = await readSmallJson(response, 2048);
    if (data?.chainId !== testnet.chainId) throw new Error();
    if (data.status === "not-configured" || data.status === "unverified") return { ...testnet, status: data.status };
    if (data.status !== "verified-installation" ||
        typeof data.token !== "string" || !isAddress(data.token) ||
        typeof data.vault !== "string" || !isAddress(data.vault) ||
        data.token === zeroAddress || data.vault === zeroAddress || data.token.toLowerCase() === data.vault.toLowerCase() ||
        typeof data.deploymentTx !== "string" || !isHash(data.deploymentTx) || data.deploymentTx === zeroHash ||
        (data.walletAccess !== "public" && data.walletAccess !== "restricted") ||
        (data.admission !== "open" && data.admission !== "exit-only") ||
        typeof data.maxShieldUnits !== "string" || !/^\d{1,11}$/.test(data.maxShieldUnits)) throw new Error();
    return {
      ...testnet, status: "verified-installation", token: data.token, vault: data.vault, deploymentTx: data.deploymentTx,
      walletAccess: data.walletAccess, admission: data.admission, maxShieldUnits: data.maxShieldUnits,
    };
  } catch { return { ...testnet, status: "unverified" }; }
}

async function inspectWalletStorage() {
  try {
    if (await getWorkspaceWalletStore().checkChallengeStorage()) return { sessionStorage: "writable" as const };
  } catch { return { sessionStorage: "unavailable" as const }; }
  return { sessionStorage: "unavailable" as const };
}

async function inspectEngineStorage() {
  try {
    const hosted = hostedEngineStore();
    if (hosted) await hosted.summary(zeroAddress);
    else getEngineOverview(zeroAddress);
    return true;
  } catch { return false; }
}

const inspectUsdg = cachedProbe(async () => {
  if (!process.env.ZENO_USDG_VAULT_ADDRESS) return { ...mainnet, status: "not-configured" as const };
  const deployment = await resolveUsdgDeployment();
  if (!deployment.available) return { ...mainnet, status: "unverified" as const };
  const { vault, verifier, token, paused, issuerPaused, blockNumber, blockHash } = deployment;
  return {
    ...mainnet, status: "verified-installation" as const, vault, verifier, token,
    admissionsPaused: paused, issuerPaused, blockNumber, blockHash,
  };
});

export const inspectWorkspace = cachedProbe(async () => {
  const [walletSignIn, mockUsdcTestnet, usdgMainnet, evaluatorLoaded, engineStorageReadable] = await Promise.all([
    withinDeadline(inspectWalletStorage(), { sessionStorage: "unavailable" }), inspectTestnet(),
    withinDeadline(inspectUsdg(), { ...mainnet, status: "unverified" }),
    withinDeadline(getEngineAvailability(), false), withinDeadline(inspectEngineStorage(), false),
  ]);
  return {
    checkedAt: new Date().toISOString(), walletSignIn: { ...walletSignIn, app: "/app" },
    engine: {
      evaluator: evaluatorLoaded ? "loaded" as const : "unavailable" as const,
      storage: engineStorageReadable ? "readable" as const : "unavailable" as const,
      app: "/dashboard/engine",
    },
    mockUsdcTestnet: { ...mockUsdcTestnet, settlement: "checked-after-sign-in", app: "/app" },
    usdgMainnet: { ...usdgMainnet, app: "/app/usdg" },
  };
});
