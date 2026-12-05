"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import type { EthereumProvider } from "@/lib/dashboard/network";
import { readUsdgReceipt } from "@/lib/usdg/client";

export type ShieldRecord = { id: Hex; nonce: Hex; units: string };
type ReceiptStatus = "pending" | "success" | "reverted";
export type VaultTransaction = { hash: Hex; actionKey: string; label: string; status: ReceiptStatus; shield?: ShieldRecord };
const word = /^0x[0-9a-f]{64}$/i;
const prefix = "zeno.usdg.transactions.v1:4663:";

function stored(key: string): VaultTransaction[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(entries)) return [];
    return entries.filter(entry => entry && word.test(entry.hash) && typeof entry.label === "string" && typeof entry.actionKey === "string" &&
      ["pending", "success", "reverted"].includes(entry.status) && (!entry.shield || (
        word.test(entry.shield.id) && word.test(entry.shield.nonce) && /^\d{1,78}$/.test(entry.shield.units)
      )));
  } catch { return []; }
}

export function savedTransactions(wallet: Address) {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(prefix) && key.endsWith(":" + wallet.toLowerCase()))
      .flatMap(stored);
  } catch { return []; }
}

// Keep transactions from other tabs and never replace an observed receipt with a pending status.
function merge(...lists: VaultTransaction[][]) {
  const byHash = new Map<Hex, VaultTransaction>();
  for (const list of lists) for (const entry of list) {
    if (byHash.get(entry.hash)?.status !== "pending" && byHash.has(entry.hash)) continue;
    byHash.set(entry.hash, entry);
  }
  return Array.from(byHash.values());
}

export function useVaultTransactions(provider: EthereumProvider, wallet: Address, vault: Address) {
  const key = `${prefix}${vault.toLowerCase()}:${wallet.toLowerCase()}`;
  const [records, setRecords] = useState(() => stored(key));
  const latest = useRef(records);
  const [storageWarning, setStorageWarning] = useState("");
  const [receiptError, setReceiptError] = useState(false);

  const update = useCallback((changes: VaultTransaction[]) => {
    const all = merge(changes, stored(key), latest.current);
    latest.current = all;
    setRecords(all);
    try { localStorage.setItem(key, JSON.stringify(all)); }
    catch { setStorageWarning("Browser storage is unavailable. Save your transaction hash and deposit details before leaving."); }
  }, [key]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key) return;
      const all = merge(stored(key), latest.current);
      latest.current = all;
      setRecords(all);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const pending = records.some(record => record.status === "pending");
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: number | undefined;
    let reading = false;
    async function check() {
      window.clearTimeout(timer);
      if (stopped || reading || document.hidden) return;
      reading = true;
      const changes: VaultTransaction[] = [];
      let failed = false;
      for (const record of latest.current.filter(item => item.status === "pending")) {
        try {
          const status = await readUsdgReceipt(provider, record.hash);
          if (status !== "pending") changes.push({ ...record, status });
        } catch { failed = true; }
      }
      reading = false;
      if (stopped) return;
      setReceiptError(failed);
      if (changes.length) update(changes);
      timer = window.setTimeout(() => void check(), 4500);
    }
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [pending, provider, update]);

  function track(hash: Hex, actionKey: string, label: string, shield?: ShieldRecord) {
    update([{ hash, actionKey, label, shield, status: "pending" }]);
  }
  return { records, pending, track, storageWarning, receiptError };
}
