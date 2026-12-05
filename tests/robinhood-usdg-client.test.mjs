import assert from "node:assert/strict";
import test from "node:test";
import { parseUsdgAmount } from "../lib/usdg/bundle.ts";
import { sendUsdgAction } from "../lib/usdg/client.ts";

const account = "0x0000000000000000000000000000000000000001";
const other = "0x0000000000000000000000000000000000000002";
const action = { type: "deposit", amount: 1n, nonce: "0x" + "ab".repeat(32) };

test("preserves six-decimal precision and rejects amounts that would round", () => {
  assert.equal(parseUsdgAmount("0.000001"), 1n);
  assert.equal(parseUsdgAmount("9007199254740993.000001"), 9007199254740993000001n);
  for (const amount of ["0", "-1", "1e6", "1.0000009", "0.0000001", "1".repeat(79)]) {
    assert.throws(() => parseUsdgAmount(amount));
  }
});

test("a disconnected release or changed account never reaches a wallet signing request", async t => {
  let accounts = [other];
  let chain = "0x1237";
  const provider = { request({ method }) {
    if (method === "eth_accounts") return accounts;
    if (method === "eth_chainId") return chain;
    assert.fail("Unexpected wallet request: " + method);
  } };
  const server = t.mock.method(globalThis, "fetch", async () => Response.json({ available: false, reason: "Deployment unavailable." }));
  await assert.rejects(sendUsdgAction(provider, {}, account, action), /Reconnect/);
  accounts = [account];
  chain = "0xb626";
  await assert.rejects(sendUsdgAction(provider, {}, account, action), /Reconnect/);
  assert.equal(server.mock.callCount(), 0);
  chain = "0x1237";
  await assert.rejects(sendUsdgAction(provider, {}, account, action), /Deployment unavailable/);
  assert.equal(server.mock.callCount(), 1);
});
