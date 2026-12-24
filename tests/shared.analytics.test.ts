import { describe, expect, it } from "vitest";
import {
  buildDailyUptimeBuckets,
  calculateMttrMs,
  calculateSloSnapshot,
  calculateUptimePct,
  computeConsecutiveFailures,
  computeConsecutiveSuccesses,
  deriveMonitorStatus,
  percentile,
} from "@sentinel-ops/shared";

describe("shared analytics", () => {
  it("computes percentiles accurately including edge cases", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([42], 50)).toBe(42);
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 100], 95)).toBe(88);
    expect(percentile([10, 20, 30, 40, 100], 99)).toBe(98);
    expect(percentile([10, 20, 30], -10)).toBe(10);
    expect(percentile([10, 20, 30], 150)).toBe(30);
  });

  it("calculates uptime percentage", () => {
    expect(calculateUptimePct([])).toBe(100);
    expect(calculateUptimePct([{ ok: true }, { ok: true }])).toBe(100);
    expect(calculateUptimePct([{ ok: true }, { ok: false }])).toBe(50);
    expect(calculateUptimePct([{ ok: true }, { ok: true }, { ok: true }, { ok: false }])).toBe(75);
  });

  it("calculates MTTR across resolved incidents only", () => {
    expect(calculateMttrMs([])).toBe(0);
    expect(
      calculateMttrMs([
        { startedAt: "2026-12-24T10:00:00Z", resolvedAt: "2026-12-24T10:10:00Z" },
        { startedAt: "2026-12-24T11:00:00Z", resolvedAt: "2026-12-24T11:20:00Z" },
        { startedAt: "2026-12-24T12:00:00Z", resolvedAt: null },
      ]),
    ).toBe(15 * 60_000);
  });

  it("counts consecutive failure and success streaks", () => {
    expect(computeConsecutiveFailures([{ ok: false }, { ok: false }, { ok: true }])).toBe(2);
    expect(computeConsecutiveFailures([{ ok: true }, { ok: false }])).toBe(0);
    expect(computeConsecutiveSuccesses([{ ok: true }, { ok: true }, { ok: false }])).toBe(2);
    expect(computeConsecutiveSuccesses([{ ok: false }, { ok: true }])).toBe(0);
  });

  it("derives monitor status including paused and maintenance", () => {
    const baseCheck = {
      id: "c1",
      monitorId: "m1",
      protocol: "http" as const,
      region: "eu-west-1",
      ok: true,
      statusCode: 200,
      latencyMs: 50,
      tlsDaysRemaining: null,
      assertionResults: [],
      suppressedByMaintenance: false,
      error: null,
      checkedAt: new Date().toISOString(),
    };
    expect(deriveMonitorStatus({ enabled: false }, [baseCheck])).toBe("paused");
    expect(deriveMonitorStatus({ enabled: true }, [])).toBe("up");
    expect(deriveMonitorStatus({ enabled: true }, [{ ...baseCheck, suppressedByMaintenance: true, ok: false }])).toBe("maintenance");
    expect(deriveMonitorStatus({ enabled: true }, [{ ...baseCheck, ok: false }])).toBe("down");
    expect(deriveMonitorStatus({ enabled: true }, [{ ...baseCheck, latencyMs: 750 }])).toBe("degraded");
    expect(deriveMonitorStatus({ enabled: true }, [baseCheck])).toBe("up");
  });

  it("calculates SLO error budget and burn rate", () => {
    const healthy = Array.from({ length: 100 }, () => ({ ok: true, suppressedByMaintenance: false }));
    const hSnap = calculateSloSnapshot(healthy, 99.0);
    expect(hSnap.status).toBe("healthy");
    expect(hSnap.errorBudgetRemainingPct).toBe(100);
    expect(hSnap.burnRate).toBe(0);

    const exhausted = Array.from({ length: 100 }, (_, i) => ({ ok: i >= 10, suppressedByMaintenance: false }));
    const eSnap = calculateSloSnapshot(exhausted, 99.0);
    expect(eSnap.status).toBe("exhausted");
    expect(eSnap.errorBudgetRemainingPct).toBe(0);
    expect(eSnap.burnRate).toBeGreaterThanOrEqual(6);
  });

  it("ignores maintenance-suppressed checks in SLO calculation", () => {
    const checks = [
      { ok: true, suppressedByMaintenance: false },
      { ok: false, suppressedByMaintenance: true },
    ];
    const snap = calculateSloSnapshot(checks, 99.9);
    expect(snap.failedChecks).toBe(0);
    expect(snap.currentPct).toBe(100);
  });

  it("builds 90 daily uptime buckets", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    const buckets = buildDailyUptimeBuckets(
      [
        { ok: true, checkedAt: "2026-12-24T10:00:00Z" },
        { ok: false, checkedAt: "2026-12-24T11:00:00Z" },
      ],
      90,
      now,
    );
    expect(buckets).toHaveLength(90);
    expect(buckets[89].date).toBe("2026-12-24");
    expect(buckets[89].uptimePct).toBe(50);
    expect(buckets[89].failedChecks).toBe(1);
    expect(buckets[0].totalChecks).toBe(0);
  });
});
