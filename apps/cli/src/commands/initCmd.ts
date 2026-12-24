import { existsSync, writeFileSync } from "node:fs";
import { stringifySentinelYaml } from "@sentinel-ops/shared";

export function runInitCommand(filePath: string, force: boolean, out: (s: string) => void): number {
  if (existsSync(filePath) && !force) {
    out(`Refusing to overwrite existing '${filePath}'. Pass --force to replace.`);
    return 1;
  }
  const sample = stringifySentinelYaml({
    version: 1,
    monitors: [
      {
        name: "Edge API Gateway",
        protocol: "http",
        target: "https://api.example.com/health",
        intervalSec: 30,
        timeoutMs: 5000,
        expectedStatus: 200,
        failureThreshold: 2,
        sloTargetPct: 99.95,
        region: "eu-west-1",
        tags: ["edge", "critical"],
      },
      {
        name: "Primary Database",
        protocol: "tcp",
        target: "db.internal:5432",
        intervalSec: 30,
        sloTargetPct: 99.99,
        region: "eu-west-1",
        tags: ["data"],
      },
      {
        name: "Public DNS",
        protocol: "dns",
        target: "api.example.com",
        intervalSec: 60,
        region: "us-east-1",
        tags: ["network"],
      },
      {
        name: "API TLS Certificate",
        protocol: "tls",
        target: "api.example.com",
        intervalSec: 3600,
        region: "eu-west-1",
        tags: ["security"],
      },
    ],
  });
  writeFileSync(filePath, sample, "utf8");
  out(`Created sample manifest: ${filePath}`);
  return 0;
}
