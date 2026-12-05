import { getEngineAvailability } from "../engine/service";
import { getEngineOverview } from "../engine/store";
import { hostedEngineStore } from "../engine/runtime-store";
import { getGatewayAvailability, getGatewayOverview } from "../gateway/service";
import { inspectNetworks } from "./connectivity";

async function readHistory(address: string) {
  try {
    const remote = hostedEngineStore();
    if (remote) {
      const engine = await remote.summary(address);
      return {
        metrics: { messages: null, executions: engine.executions, contracts: null, pending: null },
        activity: engine.activity, historyError: null,
      };
    }
  } catch {
    return { metrics: null, activity: null, historyError: "The hosted Engine history is unavailable." };
  }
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
}

export async function readOverview(address: string) {
  const [history, gateway, networks] = await Promise.all([
    readHistory(address), getGatewayAvailability(), inspectNetworks(),
  ]);
  const engineAvailable = !history.historyError && await getEngineAvailability();
  return { ...history, engineAvailable, gateway, networks, checkedAt: new Date().toISOString() };
}

export type ConsoleOverview = Awaited<ReturnType<typeof readOverview>>;
