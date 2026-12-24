import type { SentinelClient } from "@sentinel-ops/sdk";
import { formatMonitors } from "../format.js";

export async function runStatusCommand(
  client: SentinelClient,
  asJson: boolean,
  out: (s: string) => void,
): Promise<number> {
  const overview = await client.getOverview();
  if (asJson) {
    out(JSON.stringify(overview, null, 2));
    return 0;
  }
  out(
    `SentinelOps Fleet: ${overview.globalUptimePct.toFixed(2)}% uptime | ` +
      `${overview.upCount} up, ${overview.degradedCount} degraded, ${overview.downCount} down | ` +
      `${overview.openIncidents} open incident(s) | DLQ: ${overview.deadLetterCount}`,
  );
  out("");
  out(formatMonitors(overview.monitors));
  return 0;
}

export async function runProbeCommand(
  client: SentinelClient,
  monitorId: string | undefined,
  asJson: boolean,
  out: (s: string) => void,
): Promise<number> {
  if (!monitorId) {
    out("Usage: sentinel probe <monitor-id>");
    return 1;
  }
  const outcome = await client.probeMonitor(monitorId);
  out(asJson ? JSON.stringify(outcome, null, 2) : `Probe completed for ${monitorId}.`);
  return 0;
}
