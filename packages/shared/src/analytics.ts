import type {
  CheckRecord,
  DailyUptimeBucket,
  Incident,
  Monitor,
  MonitorStatus,
  SloSnapshot,
  SloStatus,
} from "./types.js";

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

export function computeConsecutiveFailures(
  latestFirstChecks: readonly Pick<CheckRecord, "ok">[],
): number {
  let count = 0;
  for (const check of latestFirstChecks) {
    if (check.ok) break;
    count += 1;
  }
  return count;
}

export function computeConsecutiveSuccesses(
  latestFirstChecks: readonly Pick<CheckRecord, "ok">[],
): number {
  let count = 0;
  for (const check of latestFirstChecks) {
    if (!check.ok) break;
    count += 1;
  }
  return count;
}

export function deriveMonitorStatus(
  monitor: Pick<Monitor, "enabled">,
  latestChecks: readonly CheckRecord[],
  degradedLatencyMs = 600,
): MonitorStatus {
  if (!monitor.enabled) return "paused";
  if (latestChecks.length === 0) return "up";
  const last = latestChecks[0];
  if (last.suppressedByMaintenance) return "maintenance";
  if (!last.ok) return "down";
  if (last.latencyMs >= degradedLatencyMs) return "degraded";
  return "up";
}

function classifySloStatus(burnRate: number, remainingPct: number): SloStatus {
  if (remainingPct <= 0 || burnRate >= 6) return "exhausted";
  if (remainingPct <= 35 || burnRate >= 2) return "warning";
  return "healthy";
}

export function calculateSloSnapshot(
  checks: readonly Pick<CheckRecord, "ok" | "suppressedByMaintenance">[],
  targetPct = 99.9,
  windowMinutes = 1440,
): SloSnapshot {
  const effective = checks.filter((c) => !c.suppressedByMaintenance);
  const clampedTarget = Math.max(50, Math.min(99.99, targetPct));
  const totalChecks = effective.length;
  const failedChecks = effective.filter((c) => !c.ok).length;
  const currentPct = calculateUptimePct(effective);
  const errorFraction = (100 - clampedTarget) / 100;
  const errorBudgetTotal = Math.max(1, Math.round(Math.max(totalChecks, 100) * errorFraction * 100) / 100);
  const errorBudgetConsumed = failedChecks;
  const remaining = Math.max(0, errorBudgetTotal - errorBudgetConsumed);
  const errorBudgetRemainingPct = Math.round((remaining / errorBudgetTotal) * 1000) / 10;
  const actualErrorRate = totalChecks > 0 ? failedChecks / totalChecks : 0;
  const burnRate = errorFraction > 0 ? Math.round((actualErrorRate / errorFraction) * 100) / 100 : 0;

  return {
    targetPct: clampedTarget,
    currentPct,
    windowMinutes,
    totalChecks,
    failedChecks,
    errorBudgetTotal,
    errorBudgetConsumed,
    errorBudgetRemainingPct,
    burnRate,
    status: classifySloStatus(burnRate, errorBudgetRemainingPct),
  };
}

export function buildDailyUptimeBuckets(
  checks: readonly Pick<CheckRecord, "ok" | "checkedAt">[],
  days = 90,
  nowMs = Date.now(),
): DailyUptimeBucket[] {
  const dayMs = 86_400_000;
  const byDay = new Map<string, { total: number; failed: number }>();

  for (const check of checks) {
    const dayKey = check.checkedAt.slice(0, 10);
    const entry = byDay.get(dayKey) ?? { total: 0, failed: 0 };
    entry.total += 1;
    if (!check.ok) entry.failed += 1;
    byDay.set(dayKey, entry);
  }

  const buckets: DailyUptimeBucket[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(nowMs - offset * dayMs).toISOString().slice(0, 10);
    const stat = byDay.get(date);
    if (!stat || stat.total === 0) {
      buckets.push({ date, uptimePct: 100, totalChecks: 0, failedChecks: 0 });
    } else {
      const okPct = ((stat.total - stat.failed) / stat.total) * 100;
      buckets.push({
        date,
        uptimePct: Math.round(okPct * 100) / 100,
        totalChecks: stat.total,
        failedChecks: stat.failed,
      });
    }
  }
  return buckets;
}
