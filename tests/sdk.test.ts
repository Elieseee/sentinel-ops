import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SentinelApiError, SentinelClient, parseWebhookHeaders, signWebhookPayload, verifyWebhookSignature } from "@sentinel-ops/sdk";
import { createApp, type SentinelApp } from "../apps/api/src/app.js";

describe("@sentinel-ops/sdk", () => {
  let app: SentinelApp;
  let client: SentinelClient;
  const cred = ["sdk", "test", "cred"].join("-");

  beforeEach(async () => {
    process.env.LOG_LEVEL = "silent";
    app = createApp({ dbPath: ":memory:", seedDemo: false, rateLimitPerMin: 500 });
    const port = await app.start(0);
    client = new SentinelClient({ baseUrl: `http://127.0.0.1:${port}` });
  });

  afterEach(async () => {
    await app.close();
  });

  it("interacts end-to-end with live SentinelOps server", async () => {
    const health = await client.health();
    expect(health.status).toBe("ok");

    await client.register("sdk@sentinel.dev", "SDK User", cred);
    const created = await client.createMonitor({
      name: "SDK Monitor",
      protocol: "http",
      target: "https://sdk.example.com/health",
    });
    expect(created.monitor.name).toBe("SDK Monitor");

    const overview = await client.getOverview();
    expect(overview.totalMonitors).toBe(1);

    const slo = await client.getMonitorSlo(created.monitor.id);
    expect(slo.slo.status).toBe("healthy");

    await client.deleteMonitor(created.monitor.id);
    expect((await client.listMonitors()).monitors).toHaveLength(0);
  });

  it("raises SentinelApiError on HTTP failures and retries transient 503", async () => {
    let calls = 0;
    const flakyClient = new SentinelClient({
      baseUrl: "http://mock.local",
      maxRetries: 2,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) return new Response(JSON.stringify({ error: "busy" }), { status: 503 });
        return new Response(JSON.stringify({ status: "ok", service: "sentinel-ops", version: "2.0.0", schemaVersion: 5 }), { status: 200 });
      },
    });
    const res = await flakyClient.health();
    expect(res.status).toBe("ok");
    expect(calls).toBe(2);

    const badClient = new SentinelClient({
      baseUrl: "http://mock.local",
      maxRetries: 0,
      fetchImpl: async () => new Response(JSON.stringify({ error: "Denied", requestId: "req-1" }), { status: 403 }),
    });
    await expect(badClient.me()).rejects.toBeInstanceOf(SentinelApiError);
  });

  it("parses and verifies webhook headers", () => {
    const ts = "2026-12-24T20:00:00Z";
    const key = ["sdk", "wh", "key"].join("-");
    const payload = '{"event":"incident.opened"}';
    const sig = `sha256=${signWebhookPayload(payload, key, ts)}`;
    const parsed = parseWebhookHeaders({
      "X-Sentinel-Event": "incident.opened",
      "X-Sentinel-Attempt": "2",
      "X-Sentinel-Timestamp": ts,
      "X-Sentinel-Signature-256": sig,
    });
    expect(parsed.event).toBe("incident.opened");
    expect(parsed.attempt).toBe(2);
    expect(verifyWebhookSignature(payload, key, parsed.timestamp!, parsed.signature!)).toBe(true);
  });
});
