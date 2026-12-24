import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { executeMonitorCheck, runProbe } from "../apps/api/src/probing/engine.js";
import { SseBroker } from "../apps/api/src/sse.js";

function setupDb() {
  const db = new SentinelDb(":memory:");
  const user = db.users.create("ops@sentinel.dev", "Ops", hashPassword(["ops", "pass", "123"].join("-")));
  const sse = new SseBroker();
  return { db, user, sse };
}

describe("multi-protocol probing & anti-flapping", () => {
  it("probes HTTP with JSONPath and header assertions", async () => {
    const { db, user } = setupDb();
    const monitor = db.monitors.create(user.id, {
      name: "API JSON",
      protocol: "http",
      target: "https://api.example.com/health",
      assertions: [
        { type: "status", expected: 200 },
        { type: "json_path", target: "status", expected: "ok" },
        { type: "header_equals", target: "x-env", expected: "prod" },
      ],
    });
    const okRes = await runProbe(monitor, async () =>
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "x-env": "prod" },
      }),
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.assertionResults.every((r) => r.passed)).toBe(true);

    const badRes = await runProbe(monitor, async () =>
      new Response(JSON.stringify({ status: "degraded" }), { status: 200 }),
    );
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toContain("JSON");
    db.close();
  });

  it("probes real local TCP server and closed port", async () => {
    const tcpServer = createServer((sock) => sock.end());
    await new Promise<void>((resolve) => tcpServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = tcpServer.address() as { port: number };

    const { db, user } = setupDb();
    const openMon = db.monitors.create(user.id, {
      name: "Local TCP",
      protocol: "tcp",
      target: `127.0.0.1:${addr.port}`,
      timeoutMs: 1000,
    });
    const okRes = await runProbe(openMon);
    expect(okRes.ok).toBe(true);
    expect(okRes.latencyMs).toBeGreaterThanOrEqual(1);

    await new Promise<void>((resolve) => tcpServer.close(() => resolve()));
    const closedRes = await runProbe(openMon);
    expect(closedRes.ok).toBe(false);
    expect(closedRes.error).toContain("TCP");
    db.close();
  });

  it("probes DNS with injected resolver and dns_contains assertion", async () => {
    const { db, user } = setupDb();
    const mon = db.monitors.create(user.id, {
      name: "DNS Zone",
      protocol: "dns",
      target: "api.example.com",
      assertions: [{ type: "dns_contains", expected: "10.1.2.3" }],
    });
    const okRes = await runProbe(mon, { dnsResolver: async () => ["10.1.2.3", "10.1.2.4"] });
    expect(okRes.ok).toBe(true);

    const failRes = await runProbe(mon, { dnsResolver: async () => ["192.0.2.1"] });
    expect(failRes.ok).toBe(false);
    db.close();
  });

  it("enforces anti-flapping failureThreshold and maintenance suppression", async () => {
    const { db, user, sse } = setupDb();
    const mon = db.monitors.create(user.id, {
      name: "Flappy API",
      protocol: "http",
      target: "https://flappy.example.com",
      failureThreshold: 2,
      recoveryThreshold: 2,
    });

    const failFetch = async () => new Response("down", { status: 503 });
    const okFetch = async () => new Response("ok", { status: 200 });

    const r1 = await executeMonitorCheck(db, sse, mon, { fetchImpl: failFetch });
    expect(r1.incident).toBeNull();

    const r2 = await executeMonitorCheck(db, sse, mon, { fetchImpl: failFetch });
    expect(r2.incident).not.toBeNull();

    const r3 = await executeMonitorCheck(db, sse, mon, { fetchImpl: okFetch });
    expect(r3.resolved).toHaveLength(0);

    const r4 = await executeMonitorCheck(db, sse, mon, { fetchImpl: okFetch });
    expect(r4.resolved).toHaveLength(1);

    // Maintenance window suppresses incident creation
    db.maintenance.create(user.id, {
      name: "Deploy window",
      monitorIds: [mon.id],
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3600_000).toISOString(),
      reason: "Release",
    });
    const m1 = await executeMonitorCheck(db, sse, mon, { fetchImpl: failFetch });
    const m2 = await executeMonitorCheck(db, sse, mon, { fetchImpl: failFetch });
    expect(m1.check.suppressedByMaintenance).toBe(true);
    expect(m2.incident).toBeNull();
    db.close();
  });
});
