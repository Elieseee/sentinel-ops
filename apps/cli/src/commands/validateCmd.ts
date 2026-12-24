import { existsSync, readFileSync } from "node:fs";
import { parseSentinelYaml, validateManifest } from "@sentinel-ops/shared";

export function runValidateCommand(filePath: string, asJson: boolean, out: (s: string) => void): number {
  if (!existsSync(filePath)) {
    out(asJson ? JSON.stringify({ ok: false, errors: [`File not found: ${filePath}`] }) : `File not found: ${filePath}`);
    return 1;
  }
  const source = readFileSync(filePath, "utf8");
  const parsed = parseSentinelYaml(source);
  const result = validateManifest(parsed);
  if (!result.ok) {
    out(asJson ? JSON.stringify(result) : `Manifest invalid:\n- ${result.errors.join("\n- ")}`);
    return 1;
  }
  out(
    asJson
      ? JSON.stringify({ ok: true, count: result.data.monitors.length, manifest: result.data })
      : `Valid manifest (${result.data.monitors.length} monitor(s) defined).`,
  );
  return 0;
}
