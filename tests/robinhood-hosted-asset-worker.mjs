import { getWorkspaceWalletStore } from "../lib/auth/workspace-store.ts";
import { assetAction, assetSnapshot } from "../lib/assets/service.ts";

// A cold Vercel instance has no in-process keys, cached deployment, or wallet ledger.
process.once("message", async ({ token }) => {
  try {
    const session = await getWorkspaceWalletStore().read(token);
    if (!session) throw new Error("The hosted session is unavailable on the second worker.");
    const state = await assetSnapshot(session);
    const { units } = await assetAction(session, token, { action: "reveal" });
    process.send({ available: state.available, operations: state.operations.map(({ id, status }) => ({ id, status })), balance: units });
  } catch (error) {
    process.send({ error: error.message });
  } finally {
    process.disconnect();
  }
});
