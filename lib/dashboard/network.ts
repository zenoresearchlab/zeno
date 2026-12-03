// Source: https://docs.robinhood.com/chain/connecting/
export const networks = {
  testnet: { id: 46630, hex: "0xb626", name: "Robinhood Testnet", rpc: "https://rpc.testnet.chain.robinhood.com", explorer: "https://explorer.testnet.chain.robinhood.com", testnet: true },
  mainnet: { id: 4663, hex: "0x1237", name: "Robinhood Mainnet", rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com", testnet: false },
} as const;
export type NetworkKey = keyof typeof networks;
export type RpcStatus = { state: "unchecked" | "checking" | "available" | "unavailable"; block: string | null; checkedAt: string | null; error?: string };
export const initialRpc: RpcStatus = { state: "unchecked", block: null, checkedAt: null };
export async function rpcRead(network: NetworkKey, method: "eth_chainId" | "eth_blockNumber" | "eth_getBalance", params: string[] = [], signal?: AbortSignal): Promise<string> {
  const response = await fetch(networks[network].rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: signal ?? AbortSignal.timeout(8000), cache: "no-store" });
  if (!response.ok) throw new Error(`RPC returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (payload.error || typeof payload.result !== "string" || !/^0x[0-9a-f]+$/i.test(payload.result)) throw new Error("RPC did not return a valid hexadecimal result.");
  return payload.result;
}
export async function checkNetwork(network: NetworkKey, signal?: AbortSignal): Promise<RpcStatus> {
  const chain = await rpcRead(network, "eth_chainId", [], signal);
  if (Number(BigInt(chain)) !== networks[network].id) throw new Error("RPC chain identity does not match the selected network.");
  const block = await rpcRead(network, "eth_blockNumber", [], signal);
  return { state: "available", block: BigInt(block).toString(), checkedAt: new Date().toISOString() };
}
export interface EthereumProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}
export type WalletOption = { id: string; name: string; provider: EthereumProvider };
export function validAddress(value: unknown): value is string { return typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value); }
