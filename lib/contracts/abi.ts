import { parseAbi } from "viem";
export const sourceAbi = parseAbi([
  "function destinationChain() view returns (uint256)",
  "function sentAt(bytes32) view returns (uint256)",
  "function send(address receiver, bytes32 nonce, bytes32 payload, address recipient, bool compute) returns (bytes32)",
  "event Dispatched(bytes32 indexed id,address indexed sender,address indexed receiver,bytes32 nonce,bytes32 payload,address recipient,bool compute)",
]);
export const receiverAbi = parseAbi([
  "function operator() view returns (address)",
  "function sourceChain() view returns (uint256)",
  "function sourceGateway() view returns (address)",
  "function receivedAt(bytes32) view returns (uint256)",
  "function requiresCompute(bytes32) view returns (bool)",
  "function recipientOf(bytes32) view returns (address)",
  "function resultOf(bytes32) view returns (bytes32)",
  "function deliver(bytes32 id,address sender,bytes32 nonce,bytes32 payload,address recipient,bool compute)",
  "function registerResult(bytes32 id,bytes32 digest)",
  "event Delivered(bytes32 indexed id,bytes32 indexed payload,address indexed recipient)",
]);
export const counterAbi = parseAbi([
  "function owner() view returns (address)",
  "function evaluator() view returns (address)",
  "function encryptedState() view returns (bytes32)",
  "function setEvaluator(address next)",
  "function publishIncrement(bytes32 request,bytes32 previous,bytes32 next)",
]);
