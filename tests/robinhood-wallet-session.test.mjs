import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { authenticate, issueChallenge, prepareWalletStore, readWalletSession } from "../lib/auth/session.ts";
import { signWorkspaceWallet } from "../components/wallet/wallet-access.tsx";

test("Robinhood network selection rotates the signed session only after the wallet confirms the target chain", async (t) => {
  const allowed = [46630, 4663];
  const networks = allowed.map(id => ({ id }));
  const origin = "https://example.test";
  const db = prepareWalletStore(new DatabaseSync(":memory:"));
  t.after(() => db.close());
  const account = privateKeyToAccount(generatePrivateKey());
  let chain = 46630;
  let challenge;
  let sessionToken;
  let ignoreSwitch = false;
  const switches = [];
  const signatures = [];

  t.mock.method(globalThis, "fetch", async (path, request) => {
    const body = JSON.parse(request.body);
    if (path === "/api/auth/challenge") {
      challenge = issueChallenge(db, body.address, body.chainId, origin, allowed);
      return Response.json({ message: challenge.message });
    }
    assert.equal(path, "/api/auth/verify");
    const verified = await authenticate(db, challenge.token, body.signature, origin, allowed, sessionToken);
    sessionToken = verified.token;
    return Response.json({ session: verified.session });
  });
  const wallet = {
    address: account.address,
    meta: { id: "test-wallet" },
    async switchChain(target) {
      switches.push(target);
      if (!ignoreSwitch) chain = target;
    },
    async getEthereumProvider() {
      return {
        async request({ method, params }) {
          if (method === "eth_accounts") return [account.address];
          if (method === "eth_chainId") return "0x" + chain.toString(16);
          assert.equal(method, "personal_sign");
          signatures.push(chain);
          return account.signMessage({ message: { raw: params[0] } });
        },
      };
    },
  };
  const select = (target, expectedAddress = account.address) =>
    signWorkspaceWallet(wallet, networks, target, () => {}, expectedAddress);

  await select(46630);
  const initialToken = sessionToken;
  assert.equal(readWalletSession(db, initialToken).chainId, 46630);
  assert.deepEqual(switches, []);
  ignoreSwitch = true;
  await assert.rejects(select(4663), /has not switched/);
  assert.deepEqual(signatures, [46630]);
  assert.equal(readWalletSession(db, initialToken).chainId, 46630);

  ignoreSwitch = false;
  await select(4663);
  assert.equal(readWalletSession(db, initialToken), null);
  assert.equal(readWalletSession(db, sessionToken).chainId, 4663);
  const mainnetToken = sessionToken;
  await assert.rejects(select(46630, privateKeyToAccount(generatePrivateKey()).address), /account has changed/);
  await select(46630);
  assert.equal(readWalletSession(db, mainnetToken), null);
  assert.equal(readWalletSession(db, sessionToken).chainId, 46630);
  assert.deepEqual(switches, [4663, 4663, 46630]);
  assert.deepEqual(signatures, [46630, 4663, 46630]);
});
