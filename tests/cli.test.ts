import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signWebhookPayload } from "@sentinel-ops/sdk";
import { runCli } from "../apps/cli/src/index.js";
import { createApp, type SentinelApp } from "../apps/api/src/app.js";

describe("@sentinel-ops/cli", () => {
  let tmpDir: string;
  let app: SentinelApp;
  let baseUrl: string;
  let token: string;

  beforeEach(async () => {
    process.env.LOG_LEVEL = "silent";
    tmpDir = mkdtempSync(join(tmpdir(), "sentinel-cli-"));
    app = createApp({ dbPath: ":memory:", seedDemo: false, rateLimitPerMin: 500 });
    const port = await app.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cli@sentinel.dev",
        name: "CLI",
        password: ["cli", "test", "cred"].join("-"),
      }),
    });
    token = ((await res.json()) as { token: string }).token;
  });

  afterEach(async () => {
    await app.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("initializes, validates, plans, applies, and checks status from sentinel.yaml", async () => {
    const file = join(tmpDir, "sentinel.yaml");
    const out: string[] = [];
    const io = { stdout: (l: string) => out.push(l) };

    expect(await runCli(["init", "-f", file], io)).toBe(0);
    expect(await runCli(["validate", "-f", file], io)).toBe(0);
    expect(out.join("\n")).toContain("Valid manifest");

    out.length = 0;
    expect(await runCli(["plan", "-f", file, "--url", baseUrl, "--token", token], io)).toBe(0);
    expect(out.join("\n")).toContain("create");

    out.length = 0;
    expect(await runCli(["apply", "-f", file, "--url", baseUrl, "--token", token], io)).toBe(0);
    expect(out.join("\n")).toContain("4 created");

    out.length = 0;
    expect(await runCli(["status", "--url", baseUrl, "--token", token], io)).toBe(0);
    expect(out.join("\n")).toContain("Edge API Gateway");
  });

  it("verifies webhook signatures and prints help/version", async () => {
    const out: string[] = [];
    const io = { stdout: (l: string) => out.push(l) };

    expect(await runCli(["--version"], io)).toBe(0);
    expect(out[0]).toBe("2.0.0");

    const key = ["cli", "verify", "key"].join("-");
    const ts = "2026-12-24T20:00:00Z";
    const payload = '{"ok":true}';
    const sig = `sha256=${signWebhookPayload(payload, key, ts)}`;

    out.length = 0;
    expect(await runCli(["verify-webhook", "--payload", payload, "--key", key, "--timestamp", ts, "--signature", sig], io)).toBe(0);
    expect(out[0]).toBe("Signature valid.");

    out.length = 0;
    expect(await runCli(["verify-webhook", "--payload", payload, "--key", "wrong", "--timestamp", ts, "--signature", sig], io)).toBe(1);
    expect(out[0]).toBe("Signature invalid.");
  });
});
