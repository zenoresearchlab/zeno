import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zeroHash } from "viem";
import initialize from "node-seal";
import { startLocalRoute } from "../scripts/gateway-local.mjs";
import { createClientKey } from "../lib/engine/bfv.ts";
import { engineContextId } from "../lib/engine/types.ts";
import { registerEncryptedPair, executeEnginePayload } from "../lib/engine/service.ts";
import { encryptedResult } from "../lib/engine/store.ts";
import {
  prepareMessage,
  resumeMessage,
  gatewaySnapshot,
  getGatewayOverview,
} from "../lib/gateway/service.ts";
import { localTransport, verifiedRoute } from "../lib/gateway/transport.ts";
import { handleContractAction } from "../lib/contracts/service.ts";
import { counterAbi, receiverAbi, sourceAbi } from "../lib/contracts/abi.ts";

async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

// This integration test starts two real, disposable Anvil nodes. No public-chain writes.
test("paired test EVMs commit, authenticate, compute and release only a confirmed encrypted result", async () => {
  const temp = mkdtempSync(join(tmpdir(), "zeno-evm-"));
  process.env.ZENO_DB_PATH = join(temp, "test.sqlite");
  process.env.ZENO_LOCAL_CHAINS = "1";
  process.env.ZENO_GATEWAY_MANIFEST = join(temp, "route.json");
  const sourcePort = await availablePort();
  let destinationPort = await availablePort();
  while (destinationPort === sourcePort) destinationPort = await availablePort();
  process.env.ZENO_LOCAL_SOURCE_PORT = String(sourcePort);
  process.env.ZENO_LOCAL_DESTINATION_PORT = String(destinationPort);
  const chain = await startLocalRoute();
  const key = createClientKey(await initialize());
  try {
    const { route, source, dest } = chain,
      owner = source.account,
      [, other] = await source.wallet.getAddresses();
    await assert.rejects(startLocalRoute(), /in use/);
    writeFileSync(process.env.ZENO_GATEWAY_MANIFEST, JSON.stringify({ ...route, sourceGenesis: zeroHash }));
    await assert.rejects(verifiedRoute(), /changed/);
    const legacyManifest = { ...route };
    for (const field of ["sourceGenesis", "destinationGenesis", "sourceBlock", "destinationBlock"]) delete legacyManifest[field];
    writeFileSync(process.env.ZENO_GATEWAY_MANIFEST, JSON.stringify(legacyManifest));
    const observed = await verifiedRoute();
    for (const field of ["sourceGenesis", "destinationGenesis", "sourceBlock", "destinationBlock"]) {
      assert.equal(observed[field], route[field]);
    }
    writeFileSync(process.env.ZENO_GATEWAY_MANIFEST, JSON.stringify(route));
    const payload = await registerEncryptedPair(owner, {
      payloadId: crypto.randomUUID(),
      contextId: engineContextId,
      keyId: key.id,
      operation: "add",
      recipient: owner.toLowerCase(),
      inputs: [17, 25].map((n) => Buffer.from(key.encrypt(n)).toString("base64")),
    });
    const args = {
      source: 31337,
      destination: 31338,
      receiver: route.destination,
      recipient: owner,
      payloadId: payload.payloadId,
      mode: "compute",
    };
    await assert.rejects(prepareMessage(owner, 46630, args));
    await assert.rejects(prepareMessage(owner, 31337, { ...args, destination: 31337 }));
    await assert.rejects(prepareMessage(owner, 31337, { ...args, receiver: other }));
    await assert.rejects(prepareMessage(other, 31337, args));
    const prepared = await prepareMessage(owner, 31337, args),
      id = prepared.message.id;
    assert.equal((await prepareMessage(owner, 31337, args)).message.id, id);
    assert.equal((await resumeMessage(owner, id)).message.status, "Awaiting signature");
    await assert.rejects(executeEnginePayload(owner, payload.payloadId));
    await assert.rejects(resumeMessage(other, id));
    const tx = await source.wallet.request({ method: "eth_sendTransaction", params: [prepared.transaction] });
    const origin = await source.client.waitForTransactionReceipt({ hash: tx });
    assert.equal(origin.status, "success");
    const duplicateArgs = [route.destination, prepared.message.nonce, payload.commitment, owner, true];
    await assert.rejects(
      source.client.simulateContract({
        address: route.source,
        abi: sourceAbi,
        functionName: "send",
        args: duplicateArgs,
        account: owner,
      }),
    );
    const deliveryArgs = [id, owner, prepared.message.nonce, payload.commitment, owner, true];
    await assert.rejects(
      dest.client.simulateContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "deliver",
        args: deliveryArgs,
        account: other,
      }),
    );
    await assert.rejects(
      dest.client.simulateContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "deliver",
        args: [zeroHash, ...deliveryArgs.slice(1)],
        account: dest.account,
      }),
    );
    // Simulate a worker stopping after mining delivery but before database persistence.
    const destinationTx = await localTransport(route).deliver(prepared.message);
    await assert.rejects(
      dest.client.simulateContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "deliver",
        args: deliveryArgs,
        account: dest.account,
      }),
    );
    const result = await resumeMessage(owner, id, tx);
    assert.equal(result.message.status, "Result available", result.message.error);
    assert.equal(result.message.sourceTx, tx);
    assert.equal(result.message.submittedTx, tx);
    assert.equal((await prepareMessage(owner, 31337, args)).message.executionId, result.message.executionId);
    assert.equal(result.message.destinationTx, destinationTx);
    assert.equal(
      await dest.client.readContract({
        address: route.destination,
        abi: receiverAbi,
        functionName: "resultOf",
        args: [id],
      }),
      result.message.resultDigest,
    );
    assert.equal((await resumeMessage(owner, id)).message.executionId, result.message.executionId);
    assert.throws(() => encryptedResult(other, result.message.executionId));
    assert.equal(
      key.decrypt(
        Buffer.from(encryptedResult(owner, result.message.executionId).ciphertext, "base64"),
        "add",
      ),
      42,
    );
    assert.equal((await gatewaySnapshot(owner)).disclosures.length, 1);
    assert.equal(getGatewayOverview(owner).messages, 1);
    assert.equal(getGatewayOverview(other).messages, 0);
    for (const kind of ["CrossChainReceiver", "EncryptedCounter"]) {
      const { transaction } = await handleContractAction(owner, 31338, { action: "deploy", kind });
      const hash = await dest.wallet.request({ method: "eth_sendTransaction", params: [transaction] });
      await dest.client.waitForTransactionReceipt({ hash });
      await assert.rejects(handleContractAction(other, 31338, { action: "confirm", kind, hash }));
      const { deployment } = await handleContractAction(owner, 31338, { action: "confirm", kind, hash });
      if (kind === "EncryptedCounter") {
        const state = await handleContractAction(owner, 31338, {
          action: "inspect",
          address: deployment.address,
        });
        assert.equal(state.encryptedState, zeroHash);
        const update = [id, zeroHash, result.message.resultDigest];
        await assert.rejects(
          dest.client.simulateContract({
            address: deployment.address,
            abi: counterAbi,
            functionName: "publishIncrement",
            args: update,
            account: other,
          }),
        );
        async function applyAddition(messageId) {
          const metadata = { address: deployment.address, parameter: messageId };
          const { transaction } = await handleContractAction(owner, 31338, {
            ...metadata,
            action: "applyAddition",
          });
          const hash = await dest.wallet.request({ method: "eth_sendTransaction", params: [transaction] });
          await dest.client.waitForTransactionReceipt({ hash });
          const confirmation = await handleContractAction(owner, 31338, {
            ...metadata,
            action: "confirmAddition",
            hash,
          });
          assert.equal(confirmation.confirmed, true);
        }
        await applyAddition(id);
        await assert.rejects(applyAddition(id));
        assert.equal(
          (await handleContractAction(owner, 31338, { action: "inspect", address: deployment.address }))
            .encryptedState,
          result.message.resultDigest,
        );
        await assert.rejects(
          dest.client.simulateContract({
            address: deployment.address,
            abi: counterAbi,
            functionName: "publishIncrement",
            args: update,
            account: owner,
          }),
        );
        const incrementPayload = await registerEncryptedPair(owner, {
          payloadId: crypto.randomUUID(),
          contextId: engineContextId,
          keyId: key.id,
          operation: "add",
          recipient: owner.toLowerCase(),
          inputs: [
            encryptedResult(owner, result.message.executionId).ciphertext,
            Buffer.from(key.encrypt(1)).toString("base64"),
          ],
        });
        const increment = await prepareMessage(owner, 31337, {
          ...args,
          payloadId: incrementPayload.payloadId,
        });
        const incrementTx = await source.wallet.request({
          method: "eth_sendTransaction",
          params: [increment.transaction],
        });
        await source.client.waitForTransactionReceipt({ hash: incrementTx });
        const advanced = await resumeMessage(owner, increment.message.id, incrementTx);
        await applyAddition(advanced.message.id);
        assert.equal(
          (await handleContractAction(owner, 31338, { action: "inspect", address: deployment.address }))
            .encryptedState,
          advanced.message.resultDigest,
        );
        assert.equal(
          key.decrypt(
            Buffer.from(encryptedResult(owner, advanced.message.executionId).ciphertext, "base64"),
            "add",
          ),
          43,
        );
      } else {
        const next = await registerEncryptedPair(owner, {
          payloadId: crypto.randomUUID(),
          contextId: engineContextId,
          keyId: key.id,
          operation: "add",
          recipient: owner.toLowerCase(),
          inputs: [0, 1].map((n) => Buffer.from(key.encrypt(n)).toString("base64")),
        });
        const msg = await prepareMessage(owner, 31337, {
          ...args,
          receiver: deployment.address,
          mode: "message",
          payloadId: next.payloadId,
        });
        const h = await source.wallet.request({ method: "eth_sendTransaction", params: [msg.transaction] });
        await source.client.waitForTransactionReceipt({ hash: h });
        const linked = await resumeMessage(owner, msg.message.id);
        assert.equal(linked.message.status, "Delivered");
        assert.equal(linked.message.executionId, null);
        assert.notEqual(
          (
            await handleContractAction(owner, 31338, {
              action: "inspect",
              address: deployment.address,
              parameter: msg.message.id,
            })
          ).receivedAt,
          "0",
        );
      }
    }
    assert.equal(getGatewayOverview(owner).contracts, 2);
  } finally {
    key.dispose();
    chain.stop();
    rmSync(temp, { recursive: true, force: true });
  }
});
