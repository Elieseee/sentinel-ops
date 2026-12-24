import type { CheckRecord, Incident, Monitor, MonitorStatus } from "./types.js";

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const clamped = Math.max(0, Math.min(100, p));
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (clamped / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return Math.round(sorted[lower]);
  const weight = rank - lower;
  return Math.round(sorted[lower] * (1 - weight) + sorted[upper] * weight);
}

export function calculateUptimePct(checks: readonly Pick<CheckRecord, "ok">[]): number {
  if (checks.length === 0) return 100;
  const okCount = checks.filter((c) => c.ok).length;
  return Math.round((okCount / checks.length) * 10000) / 100;
}

export function calculateMttrMs(
  incidents: readonly Pick<Incident, "startedAt" | "resolvedAt">[],
): number {
  const durations: number[] = [];
  for (const inc of incidents) {
    if (!inc.resolvedAt) continue;
    const start = Date.parse(inc.startedAt);
    const end = Date.parse(inc.resolvedAt);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      durations.push(end - start);
    }
  }
  if (durations.length === 0) return 0;
  return Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
}

export function deriveMonitorStatus(
  monitor: Pick<Monitor, "enabled">,
  latestChecks: readonly CheckRecord[],
  degradedLatencyMs = 600,
): MonitorStatus {
  if (!monitor.enabled) return "paused";
  if (latestChecks.length === 0) return "up";
  const last = latestChecks[0];
  if (!last.ok) return "down";
  if (last.latencyMs >= degradedLatencyMs) return "degraded";
  return "up";
}
