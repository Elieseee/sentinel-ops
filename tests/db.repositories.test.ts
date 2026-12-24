import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";

describe("SentinelDb repositories & batch queries", () => {
  let db: SentinelDb;
  let userId: string;

  beforeEach(() => {
    db = new SentinelDb(":memory:");
    const user = db.users.create("repo@sentinel.dev", "Repo", hashPassword(["repo", "pass", "123"].join("-")));
    userId = user.id;
  });

  afterEach(() => {
    db.close();
  });

  it("performs monitor CRUD and cascades check/incident deletion", () => {
    const m = db.monitors.create(userId, { name: "API", protocol: "http", target: "https://api.example.com" });
    db.checks.record({ monitorId: m.id, ok: false, statusCode: 500, latencyMs: 120, error: "500" });
    db.incidents.openIfNeeded(m, "500");

    const updated = db.monitors.update(userId, m.id, { enabled: false, tags: ["edge"] });
    expect(updated?.enabled).toBe(false);
    expect(updated?.tags).toEqual(["edge"]);
    expect(db.monitors.findByName(userId, "API")?.id).toBe(m.id);
    expect(db.monitors.listAllEnabled()).toHaveLength(0);

    expect(db.monitors.delete(userId, m.id)).toBe(true);
    expect(db.checks.listByMonitor(m.id)).toHaveLength(0);
    expect(db.incidents.list(userId)).toHaveLength(0);
  });

  it("batches recent checks per monitor via listRecentForMonitors window query", () => {
    const m1 = db.monitors.create(userId, { name: "M1", protocol: "http", target: "https://m1.example.com" });
    const m2 = db.monitors.create(userId, { name: "M2", protocol: "tcp", target: "m2:5432" });
    const m3 = db.monitors.create(userId, { name: "M3", protocol: "dns", target: "m3.example.com" });

    for (let i = 0; i < 10; i += 1) {
      db.checks.record({ monitorId: m1.id, ok: true, statusCode: 200, latencyMs: 10 + i, error: null, checkedAt: new Date(1000 + i * 1000).toISOString() });
      db.checks.record({ monitorId: m2.id, ok: i % 2 === 0, statusCode: null, latencyMs: 5 + i, error: i % 2 === 0 ? null : "fail", checkedAt: new Date(1000 + i * 1000).toISOString() });
    }

    const empty = db.checks.listRecentForMonitors([], 5);
    expect(empty.size).toBe(0);

    const batched = db.checks.listRecentForMonitors([m1.id, m2.id, m3.id], 4);
    expect(batched.get(m1.id)).toHaveLength(4);
    expect(batched.get(m1.id)?.[0].latencyMs).toBe(19);
    expect(batched.get(m2.id)).toHaveLength(4);
    expect(batched.get(m3.id)).toHaveLength(0);

    const enriched = db.listMonitorsWithStats(userId);
    expect(enriched).toHaveLength(3);
  });

  it("matches maintenance windows for global and targeted monitors", () => {
    const m1 = db.monitors.create(userId, { name: "M1", protocol: "http", target: "https://m1.example.com" });
    const m2 = db.monitors.create(userId, { name: "M2", protocol: "http", target: "https://m2.example.com" });
    const now = Date.now();
    const w = db.maintenance.create(userId, {
      name: "M1 patch",
      monitorIds: [m1.id],
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 60_000).toISOString(),
      reason: "Upgrade",
    });

    expect(db.maintenance.isMonitorInMaintenance(userId, m1.id)).toBe(true);
    expect(db.maintenance.isMonitorInMaintenance(userId, m2.id)).toBe(false);
    expect(db.maintenance.delete(userId, w.id)).toBe(true);
    expect(db.maintenance.isMonitorInMaintenance(userId, m1.id)).toBe(false);
  });

  it("manages status pages and public snapshots", () => {
    const m = db.monitors.create(userId, { name: "Web", protocol: "http", target: "https://web.example.com" });
    db.checks.record({ monitorId: m.id, ok: true, statusCode: 200, latencyMs: 32, error: null });

    const page = db.statusPages.create(userId, {
      slug: "public-core",
      title: "Core Status",
      description: "Live status",
      monitorIds: [m.id],
      isPublic: true,
    });
    expect(db.statusPages.getBySlug("public-core")?.id).toBe(page.id);
    const snap = db.getPublicStatus("public-core");
    expect(snap?.overallStatus).toBe("operational");
    expect(snap?.components).toHaveLength(1);

    db.statusPages.update(userId, page.id, { isPublic: false });
    expect(db.getPublicStatus("public-core")).toBeNull();
    expect(db.statusPages.delete(userId, page.id)).toBe(true);
  });

  it("filters audit logs by action and resource", () => {
    db.audit.record(userId, "ops", "monitor.created", "monitor", "m1", { name: "A" });
    db.audit.record(userId, "ops", "api_key.created", "api_key", "k1");
    expect(db.audit.list(userId, { action: "monitor.created" })).toHaveLength(1);
    expect(db.audit.list(userId, { resource: "api_key" })).toHaveLength(1);
    expect(db.audit.list(userId, { limit: 1 })).toHaveLength(1);
  });

  it("prunes old checks accurately", () => {
    const m = db.monitors.create(userId, { name: "Prune", protocol: "http", target: "https://p.example.com" });
    db.checks.record({ monitorId: m.id, ok: true, statusCode: 200, latencyMs: 10, error: null, checkedAt: "2020-01-01T00:00:00Z" });
    db.checks.record({ monitorId: m.id, ok: true, statusCode: 200, latencyMs: 10, error: null, checkedAt: "2026-12-24T00:00:00Z" });
    expect(db.checks.pruneOlderThan("2025-01-01T00:00:00Z")).toBe(1);
    expect(db.checks.listByMonitor(m.id)).toHaveLength(1);
  });

  it("manages user roles, revoked tokens, and seedDemoData idempotency", () => {
    expect(db.users.listAll()).toHaveLength(1);
    const updated = db.users.updateRole(userId, "admin");
    expect(updated?.role).toBe("admin");

    db.users.revokeToken("jti-123", Math.floor(Date.now() / 1000) + 60);
    expect(db.users.isTokenRevoked("jti-123")).toBe(true);
    expect(db.users.isTokenRevoked("jti-missing")).toBe(false);

    db.seedDemoData();
    const demoUser = db.users.findByEmail("demo@sentinelops.dev");
    expect(demoUser).not.toBeNull();
    db.seedDemoData();
    expect(db.monitors.listByUser(demoUser!.id)).toHaveLength(4);
  });
});
