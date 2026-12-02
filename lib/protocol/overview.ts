import { getEngineAvailability } from "../engine/service";
import { getEngineOverview } from "../engine/store";
import { getGatewayAvailability, getGatewayOverview } from "../gateway/service";
import { inspectNetworks } from "./connectivity";

export async function readOverview(address: string) {
  const [engineAvailable, gateway, networks] = await Promise.all([
    getEngineAvailability(), getGatewayAvailability(), inspectNetworks(),
  ]);
  const engine = getEngineOverview(address);
  const transport = getGatewayOverview(address);
  return {
    metrics: {
      messages: transport.messages, executions: engine.executions,
      contracts: transport.contracts, pending: engine.pending + transport.pending,
    },
    activity: [...engine.activity, ...transport.activity].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12),
    engineAvailable, gateway, networks, checkedAt: new Date().toISOString(),
  };
}

export type ConsoleOverview = Awaited<ReturnType<typeof readOverview>>;
