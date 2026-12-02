import { getProtocolNetworks, type ProtocolNetwork } from "./networks";

export type NetworkProbe = { id: number; reachable: boolean; block: string | null; checkedAt: string };
const probes = new Map<number, { until: number; result: Promise<NetworkProbe> }>();

async function inspect(network: ProtocolNetwork): Promise<NetworkProbe> {
  async function rpc(method: string) {
    const response = await fetch(network.rpc, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method, params: [], id: 1 }),
      signal: AbortSignal.timeout(3500), cache: "no-store",
    });
    if (!response.ok) throw new Error("RPC unavailable");
    const { result } = await response.json();
    if (typeof result !== "string" || !/^0x[0-9a-f]+$/i.test(result)) throw new Error("Invalid RPC result");
    return BigInt(result);
  }
  const checkedAt = new Date().toISOString();
  try {
    const [chainId, block] = await Promise.all([rpc("eth_chainId"), rpc("eth_blockNumber")]);
    if (chainId !== BigInt(network.id)) throw new Error("Chain ID mismatch");
    return { id: network.id, reachable: true, block: String(block), checkedAt };
  } catch {
    return { id: network.id, reachable: false, block: null, checkedAt };
  }
}

export function inspectNetworks() {
  return Promise.all(getProtocolNetworks().map(network => {
    const cached = probes.get(network.id);
    if (cached && cached.until > Date.now()) return cached.result;
    const result = inspect(network);
    probes.set(network.id, { until: Date.now() + 30_000, result });
    return result;
  }));
}
