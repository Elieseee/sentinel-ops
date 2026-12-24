#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { SentinelClient } from "@sentinel-ops/sdk";
import { getStringFlag, hasFlag, parseArgs } from "./args.js";
import { runApplyCommand } from "./commands/applyCmd.js";
import { runIncidentsCommand } from "./commands/incidentsCmd.js";
import { runInitCommand } from "./commands/initCmd.js";
import { runProbeCommand, runStatusCommand } from "./commands/statusCmd.js";
import { runVerifyWebhookCommand, runWebhooksCommand } from "./commands/webhooksCmd.js";
import { runValidateCommand } from "./commands/validateCmd.js";

const VERSION = "2.0.0";
const HELP = `SentinelOps CLI v${VERSION} — Monitoring-as-Code & Incident Control

Usage:
  sentinel init [-f sentinel.yaml] [--force]
  sentinel validate [-f sentinel.yaml] [--json]
  sentinel plan [-f sentinel.yaml] [--prune] [--json]
  sentinel apply [-f sentinel.yaml] [--prune] [--dry-run] [--json]
  sentinel status [--json]
  sentinel probe <monitor-id> [--json]
  sentinel incidents <list|ack|resolve|postmortem> [id] [--json]
  sentinel webhooks <list|dlq|replay> [delivery-id] [--json]
  sentinel verify-webhook --payload <json> --key <key> --timestamp <iso> --signature <sig>

Connection options (or env SENTINEL_URL, SENTINEL_TOKEN, SENTINEL_API_KEY):
  --url, -u <url>       API base URL (default: http://localhost:4000)
  --token <jwt>         Bearer JWT token
  --api-key <key>       Scoped API key (X-API-Key)
  --json                Output structured JSON
`;

export interface CliIo {
  stdout: (line: string) => void;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

async function dispatchRemoteCommand(
  cmd: string,
  args: ReturnType<typeof parseArgs>,
  client: SentinelClient,
  filePath: string,
  asJson: boolean,
  out: (line: string) => void,
): Promise<number> {
  if (cmd === "plan") {
    return runApplyCommand(client, filePath, { dryRun: true, prune: hasFlag(args, "prune"), asJson }, out);
  }
  if (cmd === "apply") {
    return runApplyCommand(client, filePath, { dryRun: hasFlag(args, "dry-run"), prune: hasFlag(args, "prune"), asJson }, out);
  }
  if (cmd === "status") return runStatusCommand(client, asJson, out);
  if (cmd === "probe") return runProbeCommand(client, args.positionals[1], asJson, out);
  if (cmd === "incidents") return runIncidentsCommand(client, args.positionals[1] ?? "list", args.positionals[2], asJson, out);
  if (cmd === "webhooks") return runWebhooksCommand(client, args.positionals[1] ?? "list", args.positionals[2], asJson, out);
  out(`Unknown command '${cmd}'. Run 'sentinel --help' for usage.`);
  return 1;
}

export async function runCli(argv: readonly string[], io: CliIo = { stdout: (l) => console.log(l) }): Promise<number> {
  const args = parseArgs(argv);
  if (hasFlag(args, "version")) {
    io.stdout(VERSION);
    return 0;
  }
  const cmd = args.positionals[0];
  if (!cmd || hasFlag(args, "help")) {
    io.stdout(HELP);
    return 0;
  }

  const filePath = getStringFlag(args, "file", "sentinel.yaml")!;
  const asJson = hasFlag(args, "json");
  const env = io.env ?? process.env;

  if (cmd === "init") return runInitCommand(filePath, hasFlag(args, "force"), io.stdout);
  if (cmd === "validate") return runValidateCommand(filePath, asJson, io.stdout);
  if (cmd === "verify-webhook") {
    return runVerifyWebhookCommand(
      getStringFlag(args, "payload"),
      getStringFlag(args, "key"),
      getStringFlag(args, "timestamp"),
      getStringFlag(args, "signature"),
      io.stdout,
    );
  }

  const client = new SentinelClient({
    baseUrl: getStringFlag(args, "url", env.SENTINEL_URL ?? "http://localhost:4000")!,
    token: getStringFlag(args, "token", env.SENTINEL_TOKEN),
    apiKey: getStringFlag(args, "api-key", env.SENTINEL_API_KEY),
    fetchImpl: io.fetchImpl,
  });

  try {
    return await dispatchRemoteCommand(cmd, args, client, filePath, asJson, io.stdout);
  } catch (err) {
    io.stdout(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  void runCli(process.argv.slice(2)).then((code) => process.exit(code));
}
