import {
  decodeFunctionData,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  isAddress,
  isAddressEqual,
  zeroAddress,
  zeroHash,
} from "viem";
import { readEnginePayload } from "../engine/store";
import artifacts from "./local-artifacts.json";
import { counterAbi, receiverAbi } from "./abi";
import { listDeployments, readMessage, saveDeployment } from "../gateway/store";
import { localClient, quoteTransaction, verifiedRoute } from "../gateway/transport";
import type { Address, Hex, LocalRoute } from "../gateway/types";

type Deployable = "EncryptedCounter" | "CrossChainReceiver";
function deploymentData(kind: Deployable, owner: Address, route: LocalRoute) {
  if (kind !== "EncryptedCounter" && kind !== "CrossChainReceiver")
    throw new Error("Template deployment is unavailable.");
  const artifact = artifacts[kind];
  return encodeDeployData({
    abi: artifact.abi,
    bytecode: artifact.bytecode as Hex,
    args:
      kind === "EncryptedCounter" ? [owner, route.operator] : [BigInt(31337), route.source, route.operator],
  });
}
export async function handleContractAction(
  owner: Address,
  chain: number,
  body: { action: string; kind: Deployable; hash: Hex; address: Address; parameter: string },
) {
  const route = await verifiedRoute();
  const client = localClient(31338);
  if (body.action === "deploy" || body.action === "confirm") {
    const data = deploymentData(body.kind, owner, route);
    if (chain !== 31338) throw new Error("Authenticate on the local destination chain.");
    if (body.action === "deploy") return quoteTransaction(31338, { from: owner, data });
    if (!/^0x[0-9a-fA-F]{64}$/.test(body.hash)) throw new Error("A deployment transaction hash is required.");
    const [receipt, tx] = await Promise.all([
      client.getTransactionReceipt({ hash: body.hash }),
      client.getTransaction({ hash: body.hash }),
    ]);
    if (
      !isAddressEqual(tx.from, owner) ||
      tx.to ||
      tx.input.toLowerCase() !== data.toLowerCase() ||
      !receipt.contractAddress ||
      receipt.status !== "success" ||
      (await client.getCode({ address: receipt.contractAddress })) !== artifacts[body.kind].runtime
    )
      throw new Error("This transaction does not verify the selected account deployment.");
    const block = await client.getBlock({ blockHash: receipt.blockHash });
    const deployment = {
      address: receipt.contractAddress,
      owner,
      chainId: 31338,
      kind: body.kind,
      tx: body.hash,
      createdAt: new Date(Number(block.timestamp) * 1000).toISOString(),
    };
    saveDeployment(deployment);
    return { deployment };
  }
  if (!body.address || !isAddress(body.address)) throw new Error("A verified deployment is required.");
  const record = listDeployments(owner).find((item) => isAddressEqual(item.address, body.address));
  if (!record || (await client.getCode({ address: record.address })) !== artifacts[record.kind].runtime)
    throw new Error("Deployment unavailable on the current chain.");
  if (record.kind === "EncryptedCounter") {
    if (body.action === "inspect") {
      const [encryptedState, evaluator] = await Promise.all([
        client.readContract({ address: record.address, abi: counterAbi, functionName: "encryptedState" }),
        client.readContract({ address: record.address, abi: counterAbi, functionName: "evaluator" }),
      ]);
      return { encryptedState, evaluator };
    }
    if (body.action === "applyAddition" || body.action === "confirmAddition") {
      if (chain !== route.destinationChain) throw new Error("Authenticate on Local destination.");
      const message = readMessage(owner, body.parameter);
      const payload = readEnginePayload(owner, message.payloadId);
      if (message.status !== "Result available" || !message.resultDigest || payload?.operation !== "add")
        throw new Error("Select a completed Gateway addition owned by this wallet.");

      const result = await client.readContract({
        address: message.receiver,
        abi: receiverAbi,
        functionName: "resultOf",
        args: [message.id],
      });
      if (result !== message.resultDigest)
        throw new Error("The destination has not registered this encrypted result.");

      if (body.action === "confirmAddition") {
        if (!/^0x[0-9a-fA-F]{64}$/.test(body.hash)) throw new Error("A transaction hash is required.");
        const [tx, receipt] = await Promise.all([
          client.getTransaction({ hash: body.hash }),
          client.getTransactionReceipt({ hash: body.hash }),
        ]);
        if (
          !tx.to ||
          !isAddressEqual(tx.to, record.address) ||
          !isAddressEqual(tx.from, owner) ||
          receipt.status !== "success"
        )
          throw new Error("Counter update receipt mismatch.");
        const decoded = decodeFunctionData({ abi: counterAbi, data: tx.input });
        if (
          decoded.functionName !== "publishIncrement" ||
          decoded.args[0] !== message.id ||
          decoded.args[2] !== result
        )
          throw new Error("Counter update arguments do not match the registered result.");
        return { confirmed: true, transaction: body.hash, encryptedState: result };
      }
      const [evaluator, previous] = await Promise.all([
        client.readContract({ address: record.address, abi: counterAbi, functionName: "evaluator" }),
        client.readContract({ address: record.address, abi: counterAbi, functionName: "encryptedState" }),
      ]);
      if (!isAddressEqual(evaluator, owner))
        throw new Error(
          "Authorize your signing wallet as the trusted evaluator before applying an addition.",
        );
      if (previous !== zeroHash && !payload.inputRefs.includes("sha256:" + previous.slice(2)))
        throw new Error("The addition must use the current encrypted counter state as an input.");
      const data = encodeFunctionData({
        abi: counterAbi,
        functionName: "publishIncrement",
        args: [message.id, previous, result],
      });
      return quoteTransaction(31338, { from: owner, to: record.address, data });
    }
    if (body.action === "rotate" || body.action === "confirmInteraction") {
      if (chain !== 31338 || !isAddress(body.parameter) || isAddressEqual(zeroAddress, body.parameter))
        throw new Error("Choose Local Destination and a valid evaluator.");
      const data = encodeFunctionData({
        abi: counterAbi,
        functionName: "setEvaluator",
        args: [getAddress(body.parameter)],
      });
      if (body.action === "rotate") return quoteTransaction(31338, { from: owner, to: record.address, data });
      const [tx, receipt] = await Promise.all([
        client.getTransaction({ hash: body.hash }),
        client.getTransactionReceipt({ hash: body.hash }),
      ]);
      if (
        !tx.to ||
        !isAddressEqual(tx.from, owner) ||
        !isAddressEqual(tx.to, record.address) ||
        tx.input !== data ||
        receipt.status !== "success"
      )
        throw new Error("Interaction receipt mismatch.");
      return { confirmed: true, transaction: body.hash };
    }
  }
  if (record.kind === "CrossChainReceiver" && body.action === "inspect") {
    const m = readMessage(owner, body.parameter);
    if (!isAddressEqual(record.address, m.receiver))
      throw new Error("This request belongs to a different receiver.");
    const [encryptedState, recipient, receivedAt] = await Promise.all([
      client.readContract({
        address: record.address,
        abi: receiverAbi,
        functionName: "resultOf",
        args: [m.id],
      }),
      client.readContract({
        address: record.address,
        abi: receiverAbi,
        functionName: "recipientOf",
        args: [m.id],
      }),
      client.readContract({
        address: record.address,
        abi: receiverAbi,
        functionName: "receivedAt",
        args: [m.id],
      }),
    ]);
    return { encryptedState, recipient, receivedAt: receivedAt.toString() };
  }
  throw new Error("Unsupported contract function.");
}
