import assert from "node:assert/strict";
import { require as loadTypeScript } from "tsx/cjs/api";
import { isAddressEqual, keccak256, toHex } from "viem";
const {
  parseUsdgBundle, readPendingShield, readUsdgAccount, readUsdgApproval, readUsdgReceipt, sendUsdgAction, shieldRequestId,
} = loadTypeScript("../lib/usdg/client.ts", import.meta.url);

// Model the extension's currently selected account and the server's verified release response.
// All contract reads, simulations, signatures and receipts use the disposable Anvil instance.
export async function browserWallet(evm, token, vault, verifier, domain) {
  const networkFetch = globalThis.fetch;
  const prospectiveImpl = evm.accounts[4];
  await evm.client.request({ method: "anvil_setCode", params: [prospectiveImpl, token.runtime] });
  await evm.client.request({ method: "anvil_setStorageAt", params: [token.address,
    "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc", toHex(BigInt(prospectiveImpl), { size: 32 })] });
  const block = await evm.client.getBlock();
  const manifest = {
    available: true, chainId: 4663, token: token.address, vault: vault.address, verifier: verifier.address, domain,
    vaultCodeHash: keccak256(await evm.client.getCode({ address: vault.address })),
    verifierCodeHash: keccak256(await evm.client.getCode({ address: verifier.address })),
    proxyCodeHash: keccak256(token.runtime), implementation: prospectiveImpl, implementationCodeHash: keccak256(token.runtime),
    artifactManifestSha256: "0".repeat(64), paused: false, issuerPaused: false, blockNumber: block.number.toString(), blockHash: block.hash,
  };
  globalThis.fetch = async (url, init) => url === "/api/protocol/usdg"
    ? Response.json(manifest)
    : networkFetch(url, init);

  function provider(account) {
    return { request(args) {
      if (args.method === "eth_accounts") return Promise.resolve([account]);
      if (args.method === "eth_sendTransaction") {
        assert.ok(isAddressEqual(args.params[0].from, account));
        assert.equal(args.params[0].value, "0x0");
        assert.equal(args.params[0].chainId, "0x1237");
      }
      return evm.client.request(args);
    } };
  }
  async function send(account, action) {
    const wallet = provider(account);
    const hash = await sendUsdgAction(wallet, manifest, account, action);
    await evm.client.waitForTransactionReceipt({ hash });
    // Anvil's finalized tag follows its epoch; advance the disposable chain.
    await evm.client.request({ method: "anvil_mine", params: ["0x41"] });
    assert.equal(await readUsdgReceipt(wallet, hash), "success");
  }
  return {
    restore() { globalThis.fetch = networkFetch; },
    account: address => readUsdgAccount(provider(address), manifest, address),
    deposit: async (account, nonce, amount) => {
      await send(account, { type: "allow", nonce, amount });
      assert.equal((await readUsdgAccount(provider(account), manifest, account)).allowance, amount);
      await send(account, { type: "deposit", nonce, amount });
      const id = shieldRequestId(domain, account, nonce, amount);
      const pending = await readPendingShield(provider(account), manifest, id);
      assert.ok(isAddressEqual(pending.owner, account));
      assert.equal(pending.amount, amount);
      return id;
    },
    refund: (account, id) => send(account, { type: "refund", id }),
    approval: async (account, file, accepted) => {
      const bundle = parseUsdgBundle(file, manifest);
      await send(account, { type: accepted ? "accept" : "revoke", bundle });
      assert.equal(await readUsdgApproval(provider(account), manifest, bundle), accepted);
    },
    execute: (account, file) => send(account, { type: "execute", bundle: parseUsdgBundle(file, manifest) }),
  };
}
