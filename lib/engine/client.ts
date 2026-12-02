"use client";

import { createClientKey } from "./bfv";
import { engineContextId, inputValue, type EngineExecution, type EngineOperation } from "./types";

let active: { owner: string; key: Promise<ReturnType<typeof createClientKey>> } | undefined;

export function clearEngineKey() {
  const previous = active;
  active = undefined;
  if (previous)
    void previous.key.then(
      (key) => key.dispose(),
      () => undefined,
    );
}

if (typeof window !== "undefined") {
  window.addEventListener("zeno:wallet-cleared", clearEngineKey);
}

async function keyFor(owner: string) {
  if (active && active.owner !== owner) clearEngineKey();
  if (!active) {
    const key = import("node-seal/throws_wasm_web_es.js").then(async ({ default: initialize }) =>
      createClientKey(await initialize()),
    );
    const entry = { owner, key };
    active = entry;
    key.catch(() => {
      if (active === entry) active = undefined;
    });
  }
  const entry = active,
    key = await entry.key;
  if (active !== entry) throw new Error("Wallet changed during encryption.");
  return key;
}

function toWire(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

export async function engineFetch<T>(path: string, payload?: unknown): Promise<T> {
  const res = await fetch(
    path,
    payload === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          cache: "no-store",
        },
  );
  const data = await res.json();
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "The Engine request failed.");
  return data as T;
}

export async function prepareEncryptedInputs(
  address: string,
  a: number,
  b: number,
  operation: EngineOperation,
) {
  inputValue(a);
  inputValue(b);
  const recipient = address.toLowerCase();
  const key = await keyFor(recipient);
  return engineFetch<{ payloadId: string; commitment: string }>("/api/protocol/engine/payload", {
    payloadId: crypto.randomUUID(),
    recipient,
    contextId: engineContextId,
    keyId: key.id,
    operation,
    inputs: [toWire(key.encrypt(a)), toWire(key.encrypt(b))],
  });
}

export function executePreparedInputs(payloadId: string) {
  return engineFetch<EngineExecution>("/api/protocol/engine/execute", { payloadId });
}

export async function hasDisclosureKey(address: string, keyId: string) {
  return !!active && active.owner === address.toLowerCase() && (await active.key).id === keyId;
}

export async function decryptExecution(address: string, execution: EngineExecution) {
  const entry = active;
  if (!entry || entry.owner !== address.toLowerCase())
    throw new Error("This tab no longer holds the decryption key for this result.");
  const key = await entry.key;
  if (entry !== active || key.id !== execution.keyId)
    throw new Error("The result belongs to another encryption key.");
  const result = await engineFetch<{ keyId: string; ciphertext: string }>(
    `/api/protocol/engine/result/${encodeURIComponent(execution.id)}`,
  );
  if (entry !== active || result.keyId !== key.id) throw new Error("Wallet or encryption key changed.");
  return key.decrypt(
    Uint8Array.from(atob(result.ciphertext), (c) => c.charCodeAt(0)),
    execution.operation,
  );
}
