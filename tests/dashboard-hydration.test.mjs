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
  data: emptyData, network: "testnet", theme: "light", address: null,
  rpc: { state: "unchecked", block: null, checkedAt: null }, walletChain: null,
  walletBusy: false, results: {}, toast: "", switchWallet: async () => {},
};
const sessionAddress = `0x${"1".repeat(40)}`;

function WalletAccount() {
  const state = useWorkspace();
  return createElement("button", { type: "button", disabled: !state.address }, state.address ?? "Wallet account");
}
function render(state, child = createElement(WalletAccount)) {
  return renderToString(createElement(WorkspaceContext.Provider, { value: state }, child));
}

test("a restored wallet session retains the server’s pending account markup during hydration", () => {
  const server = render(base);
  const restored = render({ ...base, address: sessionAddress, walletChain: 4663 });
  assert.match(server, /disabled/);
  assert.equal(restored, server);
  assert.ok(!restored.includes(sessionAddress));
});

test("late consumers hydrate with stable theme, RPC, wallet, and storage snapshots", () => {
  function Snapshot() {
    const state = useWorkspace();
    return createElement("output", { "data-theme": state.theme }, JSON.stringify({
      network: state.network, rpc: state.rpc, address: state.address, walletChain: state.walletChain,
      walletBusy: state.walletBusy, data: state.data, results: state.results, toast: state.toast,
    }));
  }
  const browserState = { ...base, theme: "dark", network: "mainnet", address: sessionAddress, walletChain: 4663, walletBusy: true,
    rpc: { state: "available", block: "123", checkedAt: "2026-11-27T00:00:00.000Z" },
    data: { version: 1, policies: [{ id: "local-policy" }], jobs: [{ id: "local-job" }], receipts: [] },
    results: { "local-job": "42" }, toast: "Wallet restored",
  };
  assert.equal(render(browserState, createElement(Snapshot)), render(base, createElement(Snapshot)));
});

test("hydration snapshots retain provider actions and do not request wallet permissions", () => {
  let switchRequests = 0;
  const switchWallet = async () => { switchRequests++; };
  function Actions() {
    assert.equal(useWorkspace().switchWallet, switchWallet);
    return createElement("span", null, "Wallet actions available");
  }
  render({ ...base, address: sessionAddress, switchWallet }, createElement(Actions));
  assert.equal(switchRequests, 0);
});
