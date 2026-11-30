import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const require = createRequire(import.meta.url);
assert.ok(process.env.ZENO_TEST_PROVIDER_FILE, "Run with node tests/run-dashboard-tests.mjs");
const { WorkspaceContext, useWorkspace } = require(process.env.ZENO_TEST_PROVIDER_FILE);
const emptyData = { version: 1, policies: [], jobs: [], receipts: [] };
const base = {
  data: emptyData, network: "testnet", theme: "light", wallets: [], address: null,
  rpc: { state: "unchecked", block: null, checkedAt: null }, walletChain: null,
  walletBusy: false, results: {}, toast: "", connect: async () => {},
};
const discoveredWallet = { id: "test-wallet", name: "Example EVM Wallet", provider: { request: async () => [] } };

function WalletOptions() {
  const state = useWorkspace();
  return createElement("div", { className: "d-wallet-options" }, state.wallets.length
    ? state.wallets.map(wallet => createElement("button", { type: "button", key: wallet.id, disabled: state.walletBusy }, wallet.name))
    : createElement("p", { className: "d-help" }, "No compatible browser wallet detected."));
}
function render(state, child = createElement(WalletOptions)) {
  return renderToString(createElement(WorkspaceContext.Provider, { value: state }, child));
}

test("wallet announcements before consumer hydration retain the server's empty-wallet markup", () => {
  const server = render(base);
  const withEarlyAnnouncement = render({ ...base, wallets: [discoveredWallet] });
  assert.match(server, /<p class="d-help">/);
  assert.equal(withEarlyAnnouncement, server);
  assert.doesNotMatch(withEarlyAnnouncement, /<button/);
});

test("late consumers hydrate with stable theme, RPC, wallet, and storage snapshots", () => {
  function Snapshot() {
    const state = useWorkspace();
    return createElement("output", { "data-theme": state.theme }, JSON.stringify({
      network: state.network, rpc: state.rpc, address: state.address, walletChain: state.walletChain,
      walletBusy: state.walletBusy, data: state.data, results: state.results, toast: state.toast,
    }));
  }
  const browserState = { ...base, theme: "dark", network: "mainnet", wallets: [discoveredWallet],
    address: `0x${"1".repeat(40)}`, walletChain: 4663, walletBusy: true,
    rpc: { state: "available", block: "123", checkedAt: "2026-11-27T00:00:00.000Z" },
    data: { version: 1, policies: [{ id: "local-policy" }], jobs: [{ id: "local-job" }], receipts: [] },
    results: { "local-job": "42" }, toast: "Wallet discovered",
  };
  assert.equal(render(browserState, createElement(Snapshot)), render(base, createElement(Snapshot)));
});

test("hydration snapshots retain provider actions and do not request wallet permissions", () => {
  let connectionRequests = 0;
  const connect = async () => { connectionRequests++; };
  function Actions() {
    assert.equal(useWorkspace().connect, connect);
    return createElement("span", null, "Wallet actions available");
  }
  render({ ...base, wallets: [discoveredWallet], connect }, createElement(Actions));
  assert.equal(connectionRequests, 0);
});
