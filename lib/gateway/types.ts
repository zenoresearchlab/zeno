export type Operation = "add" | "subtract" | "multiply";
export type Mode = "message" | "compute";
export type ContractKind = "EncryptedCounter" | "CrossChainReceiver" | "SourceGateway";
export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export interface Message {
  id: Hex;
  owner: Address;
  source: number;
  destination: number;
  receiver: Address;
  senderEndpoint: Address;
  nonce: Hex;
  recipient: Address;
  payloadId: string;
  commitment: Hex;
  mode: Mode;
  operation: Operation;
  status: string;
  timeline?: Array<{ status: string; at: string }>;
  submittedTx?: Hex;
  sourceTx: Hex | null;
  destinationTx: Hex | null;
  executionId: string | null;
  resultTx: Hex | null;
  resultDigest: Hex | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Deployment {
  address: Address;
  owner: Address;
  chainId: number;
  kind: ContractKind;
  tx: Hex;
  createdAt: string;
}
export interface LocalRoute {
  sourceGenesis?: Hex;
  destinationGenesis?: Hex;
  sourceBlock?: Hex;
  destinationBlock?: Hex;
  sourceChain: 31337;
  destinationChain: 31338;
  source: Address;
  destination: Address;
  operator: Address;
  sourceTx: Hex;
  destinationTx: Hex;
}
export interface GatewaySnapshot {
  networks: Array<{ id: number; name: string }>;
  available: boolean;
  reason: string;
  route: LocalRoute | null;
  messages: Message[];
  disclosures: Array<{
    id: string;
    executionId: string;
    messageId: string | null;
    recipient: string;
    status: string;
    at: string;
  }>;
}
export interface WalletTransaction {
  from: Address;
  to?: Address;
  data: Hex;
  value?: Hex;
  gas?: Hex;
}
export type TransactionQuote = { transaction: WalletTransaction; feeWei: string };
