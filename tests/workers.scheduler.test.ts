import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { SseBroker } from "../apps/api/src/sse.js";
import { ProbeScheduler } from "../apps/api/src/workers/probeScheduler.js";

describe("ProbeScheduler", () => {
  it("respects per-monitor intervalSec and skips paused monitors", async () => {
    const db = new SentinelDb(":memory:");
    const sse = new SseBroker();
    const user = db.users.create("sched@sentinel.dev", "Sched", hashPassword(["sch", "pass", "123"].join("-")));
    const m1 = db.monitors.create(user.id, { name: "Fast", protocol: "http", target: "https://fast.example.com", intervalSec: 10 });
    const m2 = db.monitors.create(user.id, { name: "Slow", protocol: "http", target: "https://slow.example.com", intervalSec: 60 });
    const m3 = db.monitors.create(user.id, { name: "Paused", protocol: "http", target: "https://p.example.com", intervalSec: 10 });
    db.monitors.update(user.id, m3.id, { enabled: false });

    let called = 0;
    const scheduler = new ProbeScheduler(db, sse, {
      fetchImpl: async () => {
        called += 1;
        return new Response("ok", { status: 200 });
      },
    });

    const t0 = 100_000;
    expect(await scheduler.tick(t0)).toBe(2);
    expect(await scheduler.tick(t0 + 5_000)).toBe(0);
    expect(await scheduler.tick(t0 + 11_000)).toBe(1);
    await new Promise((r) => setTimeout(r, 40));
    expect(called).toBe(3);
    expect(db.checks.listByMonitor(m1.id).length).toBeGreaterThanOrEqual(2);
    expect(db.checks.listByMonitor(m2.id).length).toBeGreaterThanOrEqual(1);
    expect(db.checks.listByMonitor(m3.id)).toHaveLength(0);
    scheduler.stop();
    db.close();
  });

  it("caps launched probes at maxConcurrency", async () => {
    const db = new SentinelDb(":memory:");
    const sse = new SseBroker();
    const user = db.users.create("cap@sentinel.dev", "Cap", hashPassword(["cap", "pass", "123"].join("-")));
    for (let i = 0; i < 5; i += 1) {
      db.monitors.create(user.id, { name: `M${i}`, protocol: "http", target: `https://m${i}.example.com`, intervalSec: 10 });
    }
    const scheduler = new ProbeScheduler(
      db,
      sse,
      {
        fetchImpl: async () => {
          await new Promise((r) => setTimeout(r, 40));
          return new Response("ok", { status: 200 });
        },
      },
      2,
    );
    expect(await scheduler.tick(100_000)).toBe(2);
    await new Promise((r) => setTimeout(r, 80));
    db.close();
  });
});
