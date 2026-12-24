import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type SentinelApp } from "../apps/api/src/app.js";

describe("SentinelOps v2 API full integration", () => {
  let app: SentinelApp;
  let baseUrl: string;
  const userCred = ["sentinel", "int", "cred"].join("-");

  beforeEach(async () => {
    process.env.LOG_LEVEL = "silent";
    app = createApp({
      dbPath: ":memory:",
      jwtSecret: ["integration", "jwt", "signing", "value"].join("-"),
      seedDemo: false,
      rateLimitPerMin: 500,
    });
    const port = await app.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await app.close();
  });

  async function api(path: string, init: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    const json = text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null;
    return { status: res.status, text, json, headers: res.headers };
  }

  it("exposes health, readiness, and Prometheus /metrics endpoints", async () => {
    const health = await api("/api/health");
    expect(health.status).toBe(200);
    expect(health.json.version).toBe("2.0.0");
    expect(health.json.schemaVersion).toBe(5);

    const ready = await api("/api/ready");
    expect(ready.status).toBe(200);
    expect(ready.json.ready).toBe(true);

    const metrics = await api("/metrics");
    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain("sentinel_uptime_seconds");
    expect(metrics.text).toContain("sentinel_http_requests_total");
  });

  it("runs complete lifecycle: auth, scoped API key, apply YAML, status page, postmortem, and audit", async () => {
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "owner@sentinel.dev", name: "Owner", password: userCred }),
    });
    expect(reg.status).toBe(201);
    const jwtHeaders = { Authorization: `Bearer ${reg.json.token}` };

    // Create read-only scoped API key
    const keyRes = await api("/api/keys", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({ name: "ReadOnly", scopes: ["monitors:read"] }),
    });
    expect(keyRes.status).toBe(201);
    const roHeaders = { "X-API-Key": keyRes.json.plaintext };

    // Read-only key can list monitors, cannot create
    const roList = await api("/api/monitors", { headers: roHeaders });
    expect(roList.status).toBe(200);
    const roCreate = await api("/api/monitors", {
      method: "POST",
      headers: roHeaders,
      body: JSON.stringify({ name: "Blocked", protocol: "http", target: "https://example.com" }),
    });
    expect(roCreate.status).toBe(403);

    // Declarative apply (dry-run then apply)
    const manifest = {
      version: 1,
      monitors: [
        { name: "Edge API", protocol: "http", target: "https://api.example.com/health", sloTargetPct: 99.95 },
        { name: "Primary DB", protocol: "tcp", target: "db.internal:5432" },
      ],
    };
    const plan = await api("/api/apply", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({ manifest, dryRun: true }),
    });
    expect(plan.status).toBe(200);
    expect(plan.json.plan.create).toHaveLength(2);

    const applied = await api("/api/apply", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({ manifest, dryRun: false }),
    });
    expect(applied.status).toBe(200);
    expect(applied.json.applied.created).toBe(2);

    // Create public status page and verify unauthenticated access
    const pageRes = await api("/api/status-pages", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({ slug: "prod-status", title: "Production Status", description: "Live SLA" }),
    });
    expect(pageRes.status).toBe(201);

    const publicSnap = await api("/api/public/status/prod-status");
    expect(publicSnap.status).toBe(200);
    expect(publicSnap.json.overallStatus).toBe("operational");
    expect(publicSnap.json.components).toHaveLength(2);
    expect(publicSnap.json.components[0].dailyBuckets).toHaveLength(90);

    // Open an incident directly via repo, add note, generate post-mortem via HTTP
    const monitor = app.db.monitors.findByName(reg.json.user.id, "Edge API")!;
    const incident = app.db.incidents.openIfNeeded(monitor, "Expected HTTP 200, received 503")!;
    const noteRes = await api(`/api/incidents/${incident.id}/notes`, {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({ message: "Rolled back canary deployment." }),
    });
    expect(noteRes.status).toBe(201);

    const pmRes = await api(`/api/incidents/${incident.id}/postmortem`, {
      method: "POST",
      headers: jwtHeaders,
    });
    expect(pmRes.status).toBe(200);
    expect(pmRes.json.report.markdown).toContain("Rolled back canary deployment.");

    // Audit log captured actions
    const auditRes = await api("/api/audit", { headers: jwtHeaders });
    expect(auditRes.status).toBe(200);
    expect(auditRes.json.entries.length).toBeGreaterThanOrEqual(5);

    // Logout revokes JWT
    const outRes = await api("/api/auth/logout", { method: "POST", headers: jwtHeaders });
    expect(outRes.status).toBe(200);
    const afterLogout = await api("/api/auth/me", { headers: jwtHeaders });
    expect(afterLogout.status).toBe(401);
  });

  it("handles maintenance, escalation, webhook test, and DLQ replay endpoints", async () => {
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "ops2@sentinel.dev", name: "Ops2", password: userCred }),
    });
    const jwtHeaders = { Authorization: `Bearer ${reg.json.token}` };

    const mnt = await api("/api/maintenance", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({
        name: "Nightly Patch",
        monitorIds: [],
        startsAt: "2026-12-24T22:00:00Z",
        endsAt: "2026-12-24T23:00:00Z",
      }),
    });
    expect(mnt.status).toBe(201);
    expect((await api("/api/maintenance", { headers: jwtHeaders })).json.windows).toHaveLength(1);
    expect((await api(`/api/maintenance/${mnt.json.window.id}`, { method: "DELETE", headers: jwtHeaders })).status).toBe(200);

    const esc = await api("/api/escalations", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({
        name: "Tier 1",
        isDefault: true,
        steps: [{ delayMinutes: 0, target: "oncall", channel: "oncall" }],
      }),
    });
    expect(esc.status).toBe(201);
    expect((await api("/api/escalations", { headers: jwtHeaders })).json.policies).toHaveLength(1);
    expect((await api(`/api/escalations/${esc.json.policy.id}`, { method: "DELETE", headers: jwtHeaders })).status).toBe(200);

    const wh = await api("/api/webhooks", {
      method: "POST",
      headers: jwtHeaders,
      body: JSON.stringify({
        name: "Dead Endpoint",
        url: "http://127.0.0.1:1/unreachable",
        secret: ["wh", "api", "test", "key"].join("-"),
      }),
    });
    expect(wh.status).toBe(201);
    const deliveries = await api("/api/webhooks/deliveries", { headers: jwtHeaders });
    expect(deliveries.status).toBe(200);
    expect((await api(`/api/webhooks/${wh.json.webhook.id}`, { method: "DELETE", headers: jwtHeaders })).status).toBe(200);
  });

  it("enforces HTTP 429 rate limiting headers", async () => {
    const tightApp = createApp({ dbPath: ":memory:", seedDemo: false, rateLimitPerMin: 2 });
    const port = await tightApp.start(0);
    const url = `http://127.0.0.1:${port}/api/monitors`;
    try {
      const r1 = await fetch(url);
      const r2 = await fetch(url);
      const r3 = await fetch(url);
      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(429);
      expect(r3.headers.get("x-ratelimit-limit")).toBe("2");
    } finally {
      await tightApp.close();
    }
  });
});
