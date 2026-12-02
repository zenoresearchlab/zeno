import { networks } from "../dashboard/network";
import { selectedPublicAssetChain } from "../assets/network-mode";

export type ProtocolNetwork = {
  id: number;
  name: string;
  rpc: string;
  explorer: string;
  testnet: boolean;
  local: boolean;
  nativeCurrency: { name: string; symbol: string; decimals: number };
};

const nativeCurrency = { name: "Ether", symbol: "ETH", decimals: 18 };

function localRpc(value: string | undefined, defaultPort: number) {
  const port = value === undefined ? defaultPort : Number(value);
  if (value !== undefined && (!/^\d{1,5}$/.test(value) || port < 1 || port > 65535)) {
    throw new Error("Local chain port must be an integer from 1 to 65535.");
  }
  return `http://127.0.0.1:${port}`;
}

// Only public wallet configuration crosses the server/client boundary.
export function getProtocolNetworks(): ProtocolNetwork[] {
  const preferred = selectedPublicAssetChain() === networks.mainnet.id
    ? [networks.mainnet, networks.testnet] : [networks.testnet, networks.mainnet];
  const publicNetworks = preferred.map(({ id, name, rpc, explorer, testnet }) => ({
    id, name, rpc, explorer, testnet, nativeCurrency, local: false,
  }));
  if (process.env.ZENO_LOCAL_CHAINS !== "1") return publicNetworks;
  return [...publicNetworks,
    { id: 31337, name: "Local source", rpc: localRpc(process.env.ZENO_LOCAL_SOURCE_PORT, 8545), explorer: "", testnet: true, local: true, nativeCurrency },
    { id: 31338, name: "Local destination", rpc: localRpc(process.env.ZENO_LOCAL_DESTINATION_PORT, 8546), explorer: "", testnet: true, local: true, nativeCurrency },
  ];
}

export type ProtocolActivity = { id: string; title: string; status: string; at: string; href: string };
