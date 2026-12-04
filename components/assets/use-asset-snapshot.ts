"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { walletError } from "@/components/wallet/wallet-access";
import { assetClient } from "@zenoresearchlab/sdk/assets";
import type { AssetSnapshot } from "@zenoresearchlab/sdk/assets/types";
import type { Address, Hex } from "@zenoresearchlab/sdk/gateway/types";

type Disclosure = { deployment: Hex; balanceRef?: Hex };

export function useAssetSnapshot(wallet: Address, chainId: number) {
  const [state, setState] = useState<AssetSnapshot | null>(null);
  const [syncError, setSyncError] = useState("");
  const [balance, setBalance] = useState<string | null>(null);
  const disclosure = useRef<Disclosure | null>(null);
  const requestFresh = useRef<(() => Promise<void>) | null>(null);
  const refresh = useCallback(() => requestFresh.current?.() ?? Promise.resolve(), []);
  const hideBalance = useCallback(() => {
    disclosure.current = null;
    setBalance(null);
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    let pending: Promise<void> | undefined;
    let readAgain = false;
    let delay = 15_000;
    const canRead = () => !stopped && !document.hidden && navigator.onLine !== false;

    async function read() {
      const tracked = disclosure.current;
      const request = new AbortController();
      controller = request;
      try {
        const value = await assetClient.snapshot({
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
          includeBalanceRef: !!tracked,
        });
        if (stopped || request.signal.aborted) return;
        if (value.chain !== chainId || value.wallet.toLowerCase() !== wallet.toLowerCase()) {
          setState(null);
          throw new Error("The wallet session changed. Reconnect to view this account.");
        }
        if (!value.available || (disclosure.current && disclosure.current.deployment !== value.deployment)) {
          hideBalance();
        } else if (tracked && disclosure.current === tracked) {
          if (!value.balanceRef || (tracked.balanceRef && tracked.balanceRef !== value.balanceRef)) hideBalance();
          else tracked.balanceRef = value.balanceRef;
        }
        setState(value);
        setSyncError("");
        const settling = value.operations.some(op => op.status === "pending" || op.status === "in transit");
        delay = value.available && (settling || value.operatorRequests?.length) ? 5_000 : 15_000;
      } catch (error) {
        if (stopped || request.signal.aborted) return;
        hideBalance();
        setSyncError(walletError(error));
        delay = 15_000;
      }
    }

    async function load(afterAction = false): Promise<void> {
      if (!canRead()) return;
      window.clearTimeout(timer);
      if (pending) {
        // A transaction needs a read started after confirmation. Focus events
        // can share the current request unless it was cancelled while hidden.
        if (afterAction || controller?.signal.aborted) readAgain = true;
        return pending;
      }
      pending = (async () => {
        do {
          readAgain = false;
          await read();
        } while (readAgain && canRead());
      })().finally(() => {
        pending = undefined;
        if (canRead()) timer = window.setTimeout(() => void load(), delay);
      });
      return pending;
    }
    function suspend() {
      window.clearTimeout(timer);
      controller?.abort();
    }
    function wake() {
      if (canRead()) void load();
      else suspend();
    }
    function offline() {
      suspend();
      hideBalance();
      setSyncError("Offline. Updates will resume when you reconnect.");
    }

    requestFresh.current = () => load(true);
    if (navigator.onLine === false) offline();
    else wake();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    return () => {
      stopped = true;
      suspend();
      disclosure.current = null;
      requestFresh.current = null;
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
    };
  }, [wallet, chainId, hideBalance]);

  async function revealBalance() {
    if (!state?.available || !state.deployment || syncError) return;
    const tracked: Disclosure = { deployment: state.deployment };
    disclosure.current = tracked;
    try {
      const value = await assetClient.reveal();
      if (disclosure.current !== tracked) return;
      if (!value.balanceRef || tracked.deployment !== value.deployment ||
          (tracked.balanceRef && tracked.balanceRef !== value.balanceRef)) {
        throw new Error("The balance changed. Reveal the current balance again.");
      }
      tracked.balanceRef = value.balanceRef;
      setBalance(value.units);
    } catch (error) {
      if (disclosure.current !== tracked) return;
      hideBalance();
      throw error;
    }
  }

  return { state, syncError, balance, refresh, hideBalance, revealBalance };
}
