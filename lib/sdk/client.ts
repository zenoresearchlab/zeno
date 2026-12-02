"use client";

import { getAddress, isAddressEqual } from "viem";
import { decryptExecution, engineFetch, executePreparedInputs, prepareEncryptedInputs } from "../engine/client";
import type { EngineExecution, EngineHistory, EngineOperation } from "../engine/types";
import { protocolJson } from "../gateway/client";
import type { Address, Deployment, GatewaySnapshot, Hex, Message, TransactionQuote } from "../gateway/types";
import type { EthereumProvider } from "../dashboard/network";
import { assetClient } from "./assets";

type GatewayResponse = { message: Message } & Partial<TransactionQuote>;
type Session = { address: Address; chainId: number; expiresAt: number };

/** A same-origin browser client. Authentication is performed by the workspace wallet screen. */
export async function connectProtocolClient() {
  const { session } = await engineFetch<{ session: Session }>("/api/auth/session");
  const gateway = () => protocolJson<GatewaySnapshot>("gateway");
  const resume = (id: string, submittedTx?: Hex) => protocolJson<GatewayResponse>("gateway", {
    action: "resume", id, submittedTx,
  });
  return {
    session,
    assets: assetClient,
    encrypt: (a: number, b: number, operation: EngineOperation) => prepareEncryptedInputs(session.address, a, b, operation),
    execute: executePreparedInputs,
    decrypt: (execution: EngineExecution) => decryptExecution(session.address, execution),
    history: () => engineFetch<EngineHistory>("/api/protocol/engine"),
    gateway,
    async prepareMessage(payloadId: string, mode: "compute" | "message" = "compute", customReceiver?: Address) {
      const { available, route, reason } = await gateway();
      if (!available || !route) throw new Error(reason);
      if (route.sourceChain !== session.chainId) throw new Error("Authenticate on the source network first.");
      return protocolJson<GatewayResponse>("gateway", {
        action: "prepare", payloadId, mode, source: route.sourceChain, destination: route.destinationChain,
        receiver: customReceiver ?? route.destination, recipient: session.address,
      });
    },
    async signSource(prepared: GatewayResponse, provider: EthereumProvider): Promise<Hex> {
      // Reconcile before prompting again when a caller resumes an interrupted submission.
      const { message, transaction } = await resume(prepared.message.id);
      const submitted = message.sourceTx || message.submittedTx;
      if (submitted) return submitted;
      if (!transaction) throw new Error(message.error || "This request is not awaiting a signature.");
      const accounts = await provider.request({ method: "eth_accounts" });
      const chain = await provider.request({ method: "eth_chainId" });
      if (!Array.isArray(accounts) || !accounts.length || getAddress(accounts[0]) !== getAddress(session.address)
        || typeof chain !== "string" || Number(BigInt(chain)) !== message.source
        || !isAddressEqual(transaction.from, session.address)
        || !transaction.to || !isAddressEqual(transaction.to, message.senderEndpoint)) {
        throw new Error("The active wallet or network no longer matches the prepared request.");
      }
      const hash = await provider.request({ method: "eth_sendTransaction", params: [transaction] });
      if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) {
        throw new Error("The wallet did not return a transaction hash. Resume the request to check its status.");
      }
      return hash as Hex;
    },
    resume,
    contracts: () => protocolJson<{ deployments: Deployment[] }>("contracts"),
    inspectContract: (address: Address, parameter = "") => protocolJson<Record<string, unknown>>("contracts", { action: "inspect", address, parameter }),
  };
}
