import { fork, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import type { Hex } from "viem";
import { createBfvContext } from "../engine/bfv";
import { isHostedOnVercel } from "../protocol/paths";
import type { AssetPublicContext } from "./asset-client-crypto";
import { readAssetBody, type AssetDirection, type AssetKmsCommand } from "./asset-envelope";
import { evaluateAssetDelta } from "./asset-evaluator";

export { assetCipherRef } from "./asset-envelope";

let worker: ChildProcess | undefined;
let nextId = 0;
const waiting = new Map<number, { resolve: (data: unknown) => void; reject: (error: Error) => void }>();

function kms<T>(command: AssetKmsCommand): Promise<T> {
  if (isHostedOnVercel()) {
    return import("./hosted-key-service").then(({ dispatchHostedKeyCommand }) => dispatchHostedKeyCommand<T>(command));
  }
  if (!worker) {
    // The wallet server only launches a local, pipe-connected policy service.
    // No listening port, master key, or generic decrypt command is exposed.
    const entry = resolve(process.cwd(), "scripts", "asset-kms.ts");
    const child = fork(/* turbopackIgnore: true */ entry, [], {
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    worker = child;
    child.unref();
    child.on("message", (response: { id: number; ok: boolean; data?: unknown; error?: string }) => {
      const entry = waiting.get(response.id);
      if (!entry) return;
      waiting.delete(response.id);
      if (!waiting.size) child.channel?.unref();
      if (response.ok) entry.resolve(response.data);
      else entry.reject(new Error(response.error || "Asset key service unavailable."));
    });
    function disconnected() {
      if (worker !== child) return;
      worker = undefined;
      for (const entry of waiting.values()) entry.reject(new Error("Asset key service unavailable."));
      waiting.clear();
    }
    child.once("error", disconnected);
    child.once("disconnect", disconnected);
    child.once("exit", disconnected);
  }
  const child = worker,
    id = ++nextId;
  child.channel?.ref();
  return new Promise((resolveResult, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      if (!waiting.size) child.channel?.unref();
      reject(new Error("Asset key service timed out."));
    }, 30000);
    waiting.set(id, {
      resolve: (data) => {
        clearTimeout(timer);
        resolveResult(data as T);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    child.send({ id, command }, (error) => {
      if (error) {
        waiting.get(id)?.reject(new Error("Asset key service unavailable."));
        waiting.delete(id);
        if (!waiting.size) child.channel?.unref();
      }
    });
  });
}

function loadEvaluator() {
  return import("node-seal/throws_wasm_node_umd.js").then(async ({ default: initialize }) => {
    const seal = await initialize();
    return { seal, context: createBfvContext(seal, 38) };
  });
}
let evaluator: ReturnType<typeof loadEvaluator> | undefined;

export function getAssetPublicContext() {
  return kms<AssetPublicContext>({ action: "context" });
}
export function admitAssetAmount(binding: string, sealed: string) {
  return kms<string>({ action: "admit", binding, sealed });
}
export function publicAssetAmount(units: bigint, binding: string) {
  return kms<string>({ action: "public", units: units.toString(), binding });
}

export async function applyAssetDelta(
  owner: string,
  chain: number,
  previous: string | null,
  amount: string,
  direction: AssetDirection,
) {
  const operand = readAssetBody(amount);
  let candidate = operand.cipher;
  if (previous !== null) {
    const { seal, context } = await (evaluator ??= loadEvaluator());
    candidate = evaluateAssetDelta(seal, context, readAssetBody(previous).cipher, operand.cipher, direction);
  } else if (direction === "debit") {
    throw new Error("Insufficient confidential balance.");
  }
  return kms<string>({ action: "transition", owner, chain, previous, amount, direction, candidate });
}

export function revealAssetBalance(token: string, owner: string, chain: number, balance: string | null) {
  return kms<string>({ action: "balance", token, owner, chain, balance });
}
export function checkAssetExit(token: string, owner: string, chain: number, balance: string | null, units: bigint) {
  return kms<"insufficient" | "full" | "partial">({ action: "checkExit", token, owner, chain, balance, units: units.toString() });
}
export function revealAssetAmount(
  token: string,
  owner: string,
  chain: number,
  amount: string,
  binding: string,
  request: Hex,
) {
  return kms<string>({ action: "amount", token, owner, chain, amount, binding, request });
}
