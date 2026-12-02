import { randomBytes } from "node:crypto";
import { getAddress, isAddress, isAddressEqual } from "viem";
import { getProtocolNetworks } from "../protocol/networks";
import { listDisclosureRequests } from "../engine/store";
import { executeEnginePayload, readEnginePayload } from "../engine/service";
import {
  listDeployments,
  listMessages,
  lockMessage,
  readMessage,
  releaseMessage,
  saveMessage,
  upsertMessage,
} from "./store";
import { localClient, localTransport, messageId, verifiedRoute } from "./transport";
import artifacts from "../contracts/local-artifacts.json";
import { receiverAbi } from "../contracts/abi";
import type { Address, GatewaySnapshot, Hex, Mode } from "./types";

export async function getGatewayAvailability() {
  try {
    const route = await verifiedRoute();
    const endpoints: Partial<Record<number, Address>> = {
      [route.sourceChain]: route.source, [route.destinationChain]: route.destination,
    };
    return {
      available: true,
      reason: "Verified local EVM route",
      endpoints,
    };
  } catch {
    return {
      available: false,
      reason: "No verified local route. Start the two test chains and configure their endpoints.",
      endpoints: null,
    };
  }
}
export async function gatewaySnapshot(owner: string): Promise<GatewaySnapshot> {
  const networks = getProtocolNetworks().map(({ id, name }) => ({ id, name }));
  const messages = listMessages(owner),
    disclosures = listDisclosureRequests(owner).filter((item) => item.messageId);
  try {
    const route = await verifiedRoute();
    return {
      available: true,
      reason: "Operator-relayed local test route",
      route,
      messages,
      disclosures,
      networks,
    };
  } catch {
    return {
      available: false,
      reason:
        "Robinhood protocol endpoints are unavailable. Start the local two-chain relay to send a request.",
      route: null,
      messages,
      disclosures,
      networks,
    };
  }
}
export function getGatewayOverview(owner: string) {
  const rows = listMessages(owner),
    deployments = listDeployments(owner);
  return {
    messages: rows.filter((m) => m.sourceTx).length,
    contracts: deployments.length,
    pending: rows.filter((m) => !["Delivered", "Result available", "Failed"].includes(m.status)).length,
    activity: [
      ...rows.map((m) => ({
        id: m.id,
        title: "Cross-chain " + (m.mode === "compute" ? "computation" : "message"),
        status: m.status,
        at: m.updatedAt,
        href: "/dashboard/gateway?message=" + m.id,
      })),
      ...deployments.map((d) => ({
        id: d.tx,
        title: d.kind + " deployment",
        status: "Confirmed",
        at: d.createdAt,
        href: "/dashboard/contracts",
      })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 12),
  };
}

async function ownerRoute(owner: Address, receiver: string) {
  const route = await verifiedRoute();
  if (!isAddress(receiver)) throw new Error("Enter a valid receiver address.");
  if (isAddressEqual(receiver, route.destination)) return route;
  const deployment = listDeployments(owner).find(
    (d) => d.kind === "CrossChainReceiver" && d.chainId === 31338 && isAddressEqual(d.address, receiver),
  );
  if (!deployment)
    throw new Error("The receiver must be a verified route endpoint or your confirmed receiver deployment.");
  const client = localClient(31338);
  const [code, source, gateway, operator, receipt] = await Promise.all([
    client.getCode({ address: receiver }),
    client.readContract({ address: receiver, abi: receiverAbi, functionName: "sourceChain" }),
    client.readContract({ address: receiver, abi: receiverAbi, functionName: "sourceGateway" }),
    client.readContract({ address: receiver, abi: receiverAbi, functionName: "operator" }),
    client.getTransactionReceipt({ hash: deployment.tx }),
  ]);
  if (
    code !== artifacts.CrossChainReceiver.runtime ||
    source !== BigInt(31337) ||
    !isAddressEqual(route.source, gateway) ||
    !isAddressEqual(operator, route.operator) ||
    !receipt.contractAddress ||
    !isAddressEqual(receipt.contractAddress, receiver)
  )
    throw new Error("Receiver is unavailable on this route.");
  return { ...route, destination: receiver, destinationTx: deployment.tx };
}

export async function prepareMessage(
  owner: Address,
  chainId: number,
  args: {
    source: number;
    destination: number;
    receiver: string;
    recipient: string;
    payloadId: string;
    mode: Mode;
  },
) {
  const route = await ownerRoute(owner, args.receiver);
  if (
    chainId !== route.sourceChain ||
    args.source !== route.sourceChain ||
    args.destination !== route.destinationChain ||
    !isAddress(args.receiver) ||
    !isAddressEqual(args.receiver, route.destination)
  )
    throw new Error("Select the verified local source, destination, and receiving contract.");
  if (!isAddress(args.recipient) || !isAddressEqual(owner, args.recipient))
    throw new Error("The recipient must own the local encryption context.");
  if (args.mode !== "message" && args.mode !== "compute") throw new Error("Unknown execution mode.");
  const payload = readEnginePayload(owner, args.payloadId);
  if (!payload) throw new Error("No encrypted inputs available for this account.");
  const nonce = ("0x" + randomBytes(32).toString("hex")) as Hex;
  const now = new Date().toISOString();
  const message = upsertMessage({
    id: messageId(route, owner, nonce, payload.commitment as Hex, args.mode),
    owner: getAddress(owner),
    recipient: getAddress(owner),
    senderEndpoint: route.source,
    nonce,
    source: route.sourceChain,
    destination: route.destinationChain,
    receiver: route.destination,
    mode: args.mode,
    operation: payload.operation,
    payloadId: payload.id,
    commitment: payload.commitment as Hex,
    status: "Awaiting signature",
    timeline: [
      { status: "Inputs encrypted", at: now },
      { status: "Awaiting signature", at: now },
    ],
    createdAt: now,
    updatedAt: now,
    sourceTx: null,
    destinationTx: null,
    executionId: null,
    resultDigest: null,
    resultTx: null,
    error: null,
  });
  if (message.mode !== args.mode || !isAddressEqual(message.receiver, route.destination))
    throw new Error("This encrypted payload already belongs to a different request.");
  const adapter = localTransport(route);
  if (message.sourceTx || message.status === "Failed") return { message };
  if (await adapter.confirmedSource(message)) return resumeMessage(owner, message.id);
  return { message, ...(await adapter.quote(message)) };
}

export async function resumeMessage(owner: Address, id: string, submitted?: Hex) {
  const tag = lockMessage(owner, id);
  try {
    const m = readMessage(owner, id);
    if (["Delivered", "Result available", "Failed"].includes(m.status)) return { message: m };
    function checkpoint(status: string) {
      m.status = status;
      m.timeline ??= [];
      if (!m.timeline.some((entry) => entry.status === status))
        m.timeline.push({ status, at: new Date().toISOString() });
      m.error = null;
      saveMessage(m, tag);
    }
    try {
      const adapter = localTransport(await ownerRoute(owner, m.receiver));
      const sourceTx = await adapter.confirmedSource(m);
      if (!sourceTx && (submitted || m.submittedTx)) {
        const submittedTx = submitted || m.submittedTx!;
        const state = await adapter.inspectSubmission(m, submittedTx);
        if (state === "missing") {
          delete m.submittedTx;
        } else {
          m.submittedTx = submittedTx;
        }
        if (state === "reverted") {
          m.status = "Failed";
          m.error = "The source transaction reverted. Prepare a fresh request.";
          saveMessage(m, tag);
          return { message: m };
        }
        if (state === "pending") {
          checkpoint("Awaiting source confirmation");
          return { message: m };
        }
      }
      if (!sourceTx) {
        if (m.sourceTx) throw new Error("The previously recorded source event is no longer canonical.");
        checkpoint("Awaiting signature");
        return { message: m, ...(await adapter.quote(m)) };
      }
      m.sourceTx = sourceTx;
      m.submittedTx = sourceTx;
      checkpoint("Source confirmed");
      // confirmedSource checked canonical inclusion and the entire domain-bound event.
      checkpoint("Message verified");
      m.destinationTx = await adapter.deliver(m);
      if (m.mode === "message") {
        checkpoint("Delivered");
        return { message: m };
      }
      checkpoint("Destination received");
      checkpoint("Computing");
      const execution = await executeEnginePayload(owner, m.payloadId, m.id);
      if (execution.status === "failed") {
        m.status = "Failed";
        m.error = "Encrypted evaluation failed. Prepare a new request with fresh inputs.";
        saveMessage(m, tag);
        return { message: m };
      }
      if (!execution.outputDigest) throw new Error("Encrypted execution is still running.");
      m.executionId = execution.id;
      m.resultDigest = execution.outputDigest as Hex;
      m.resultTx = await adapter.register(m, m.resultDigest);
      checkpoint("Result available");
      return { message: m };
    } catch {
      m.status = "Retryable";
      m.error =
        "The route, execution service, or confirmation is unavailable. Retry to reconcile confirmed events.";
      saveMessage(m, tag);
      return { message: m };
    }
  } finally {
    releaseMessage(id, tag);
  }
}
