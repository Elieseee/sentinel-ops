import { existsSync, readFileSync } from "node:fs";
import type { SentinelClient } from "@sentinel-ops/sdk";
import { parseSentinelYaml, validateManifest } from "@sentinel-ops/shared";
import { formatDiffPlan } from "../format.js";

export async function runApplyCommand(
  client: SentinelClient,
  filePath: string,
  options: { dryRun: boolean; prune: boolean; asJson: boolean },
  out: (s: string) => void,
): Promise<number> {
  if (!existsSync(filePath)) {
    out(`File not found: ${filePath}`);
    return 1;
  }
  const parsed = parseSentinelYaml(readFileSync(filePath, "utf8"));
  const validated = validateManifest(parsed);
  if (!validated.ok) {
    out(`Manifest invalid:\n- ${validated.errors.join("\n- ")}`);
    return 1;
  }

  if (options.dryRun) {
    const res = await client.planApply(validated.data, options.prune);
    out(options.asJson ? JSON.stringify(res, null, 2) : `Plan (dry-run):\n${formatDiffPlan(res.plan)}`);
    return 0;
  }

  const res = await client.applyManifest(validated.data, options.prune);
  if (options.asJson) {
    out(JSON.stringify(res, null, 2));
  } else {
    out(`Applied manifest:\n${formatDiffPlan(res.plan)}`);
    out(`Summary: ${res.applied.created} created, ${res.applied.updated} updated, ${res.applied.deleted} deleted.`);
  }
  return 0;
}
