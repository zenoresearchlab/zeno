import { getEngineAvailability } from "../engine/service";
import { getEngineOverview } from "../engine/store";
import { getGatewayAvailability, getGatewayOverview } from "../gateway/service";
import { inspectNetworks } from "./connectivity";
import { ProtocolStorageUnavailable } from "./db";

function readHistory(address: string) {
  try {
    const engine = getEngineOverview(address);
    const transport = getGatewayOverview(address);
    return {
      metrics: {
        messages: transport.messages, executions: engine.executions,
        contracts: transport.contracts, pending: engine.pending + transport.pending,
      },
      activity: [...engine.activity, ...transport.activity].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12),
      historyError: null,
    };
  } catch (error) {
    if (!(error instanceof ProtocolStorageUnavailable)) throw error;
    return { metrics: null, activity: null, historyError: error.message };
  }
}

export async function readOverview(address: string) {
  const history = readHistory(address);
  const [engineAvailable, gateway, networks] = await Promise.all([
    history.historyError ? false : getEngineAvailability(), getGatewayAvailability(), inspectNetworks(),
  ]);
  return { ...history, engineAvailable, gateway, networks, checkedAt: new Date().toISOString() };
}

export type ConsoleOverview = Awaited<ReturnType<typeof readOverview>>;
