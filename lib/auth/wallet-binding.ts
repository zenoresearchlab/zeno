import type { EthereumProvider } from "../dashboard/network";
import type { WalletSession } from "./session";

type WalletResult = "matched" | "changed" | "unavailable";

// An empty account list or an offline RPC is common while the extension is restoring.
export async function probeSessionWallet(provider: EthereumProvider, session: WalletSession): Promise<WalletResult> {
  try {
    const accounts = await provider.request({ method: "eth_accounts" });
    const address = Array.isArray(accounts) ? accounts[0] : undefined;
    if (typeof address !== "string" || !/^0x[\da-f]{40}$/i.test(address)) return "unavailable";
    if (address.toLowerCase() !== session.address.toLowerCase()) return "changed";

    const chain = await provider.request({ method: "eth_chainId" });
    if (typeof chain !== "string" || !/^0x[\da-f]+$/i.test(chain)) return "unavailable";
    return BigInt(chain) === BigInt(session.chainId) ? "matched" : "changed";
  } catch {
    return "unavailable";
  }
}

// Check again at the signature boundary because a quote can outlive its wallet connection.
export function sessionSigner(
  provider: EthereumProvider, session: WalletSession,
  active: () => boolean, changed: () => void,
): EthereumProvider {
  return {
    async request(args) {
      if (!active() || session.expiresAt <= Date.now()) throw new Error("Reconnect your wallet before signing.");
      const result = await probeSessionWallet(provider, session);
      if (!active() || session.expiresAt <= Date.now()) throw new Error("Your wallet session changed.");
      if (result === "changed") {
        changed();
        throw new Error("Your wallet account or network has changed.");
      }
      if (result === "unavailable") throw new Error("Unlock or reconnect your wallet before signing.");
      return provider.request(args);
    },
  };
}
