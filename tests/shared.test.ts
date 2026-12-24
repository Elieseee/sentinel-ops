import { describe, expect, it } from "vitest";
import {
  calculateMttrMs,
  calculateUptimePct,
  deriveMonitorStatus,
  percentile,
} from "../packages/shared/src/analytics.js";

describe("shared analytics", () => {
  it("computes percentiles accurately", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 95)).toBe(48);
  });

  it("computes uptime percentage and MTTR", () => {
    expect(calculateUptimePct([])).toBe(100);
    expect(calculateUptimePct([{ ok: true }, { ok: true }, { ok: true }, { ok: false }])).toBe(75);
    expect(
      calculateMttrMs([
        { startedAt: "2026-01-01T00:00:00Z", resolvedAt: "2026-01-01T00:10:00Z" },
        { startedAt: "2026-01-01T01:00:00Z", resolvedAt: null },
      ]),
    ).toBe(600000);
  });

  it("derives monitor status cleanly", () => {
    expect(deriveMonitorStatus({ enabled: false }, [])).toBe("paused");
    expect(deriveMonitorStatus({ enabled: true }, [])).toBe("up");
    expect(
      deriveMonitorStatus({ enabled: true }, [
        { id: "1", monitorId: "m", ok: false, statusCode: 503, latencyMs: 120, error: "err", checkedAt: "" },
      ]),
    ).toBe("down");
    expect(
      deriveMonitorStatus({ enabled: true }, [
        { id: "1", monitorId: "m", ok: true, statusCode: 200, latencyMs: 850, error: null, checkedAt: "" },
      ]),
    ).toBe("degraded");
  });
});
