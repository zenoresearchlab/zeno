// Test-only adapter around a disposable loopback Anvil process. The fixture
// models the registered genesis identity and an independently advancing L2
// finalized tag. It never forwards to the real Robinhood network.
import { createServer } from "node:http";
import { once } from "node:events";
import { toFunctionSelector, toHex } from "viem";
import { robinhoodGenesis } from "../lib/assets/robinhood.ts";

export async function rehearsalRpc(evm, chain) {
  if (new URL(evm.rpc).hostname !== "127.0.0.1") throw new Error("Rehearsal requires a loopback EVM");
  let finalized = null,
    genesis = robinhoodGenesis[chain],
    droppedResponse = false;
  let interruptedSend = false;
  let pendingDepositReport = null;
  const pendingSelector = toFunctionSelector("pendingDeposits()");
  const methodCounts = new Map();
  async function dispatch(item) {
    const method = item.method;
    methodCounts.set(method, (methodCounts.get(method) || 0) + 1);
    if (method === "eth_sendRawTransaction" && interruptedSend) {
      interruptedSend = false;
      return {
        id: item.id,
        jsonrpc: "2.0",
        error: { code: -32000, message: "Simulated loss before submission" },
      };
    }
    const params = [...(item.params || [])];
    if (method === "eth_call" && pendingDepositReport !== null && params[0]?.data === pendingSelector) {
      return { id: item.id, jsonrpc: "2.0", result: toHex(pendingDepositReport, { size: 32 }) };
    }
    if (method === "eth_getBlockByNumber" && params[0] === "finalized") params[0] = finalized ?? "latest";
    if (method === "eth_getTransactionCount" && params[1] === "finalized") params[1] = finalized ?? "latest";
    if (method === "eth_call" && params[1] === "finalized") params[1] = finalized ?? "latest";
    const upstream = await fetch(evm.rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...item, params }),
    });
    const json = await upstream.json();
    if (method === "eth_getBlockByNumber" && params[0] === "0x0" && json.result) json.result.hash = genesis;
    if (method === "eth_sendRawTransaction" && droppedResponse) {
      droppedResponse = false;
      return {
        id: item.id,
        jsonrpc: "2.0",
        error: { code: -32000, message: "Simulated lost broadcast response" },
      };
    }
    return json;
  }
  const server = createServer(async (req, res) => {
    try {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
      const result = Array.isArray(body) ? await Promise.all(body.map(dispatch)) : await dispatch(body);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(result));
    } catch {
      res.statusCode = 500;
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    methodCounts,
    setPendingDepositReport: (units) => { pendingDepositReport = units; },
    setFinalized: (block) => {
      finalized = block === null ? null : "0x" + BigInt(block).toString(16);
    },
    setGenesis: (hash) => {
      genesis = hash;
    },
    interruptNextSend: () => {
      interruptedSend = true;
    },
    dropBroadcastResponse: () => {
      droppedResponse = true;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
