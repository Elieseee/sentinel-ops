import type { SentinelClient } from "@sentinel-ops/sdk";
import { formatIncidents } from "../format.js";

export async function runIncidentsCommand(
  client: SentinelClient,
  sub: string,
  targetId: string | undefined,
  asJson: boolean,
  out: (s: string) => void,
): Promise<number> {
  if (sub === "list" || !sub) {
    const res = await client.listIncidents();
    out(asJson ? JSON.stringify(res, null, 2) : formatIncidents(res.incidents));
    return 0;
  }
  if (!targetId) {
    out(`Usage: sentinel incidents ${sub} <incident-id>`);
    return 1;
  }
  if (sub === "ack") {
    const res = await client.updateIncident(targetId, "acknowledged");
    out(asJson ? JSON.stringify(res, null, 2) : `Acknowledged incident ${res.incident.id}.`);
    return 0;
  }
  if (sub === "resolve") {
    const res = await client.updateIncident(targetId, "resolved");
    out(asJson ? JSON.stringify(res, null, 2) : `Resolved incident ${res.incident.id}.`);
    return 0;
  }
  if (sub === "postmortem") {
    const res = await client.generatePostMortem(targetId);
    out(asJson ? JSON.stringify(res, null, 2) : res.report.markdown);
    return 0;
  }
  out(`Unknown incidents subcommand: ${sub}`);
  return 1;
}
