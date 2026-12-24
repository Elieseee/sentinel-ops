import type { CheckRecord } from "@sentinel-ops/shared";

interface SparklineChartProps {
  checks: readonly CheckRecord[];
  height?: number;
}

export function SparklineChart({ checks, height = 36 }: SparklineChartProps) {
  if (checks.length === 0) return <span className="muted">No samples</span>;
  const max = Math.max(100, ...checks.map((c) => c.latencyMs));
  const width = 140;
  const step = width / Math.max(1, checks.length - 1);
  const points = checks
    .map((c, i) => {
      const x = Math.round(i * step * 10) / 10;
      const y = Math.round((height - (c.latencyMs / max) * (height - 6) - 3) * 10) / 10;
      return `${x},${y}`;
    })
    .join(" ");

  const hasFail = checks.some((c) => !c.ok);
  const stroke = hasFail ? "#f59e0b" : "#34d399";

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="sparkline" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="2" points={points} />
    </svg>
  );
}

export function UptimeBars({ checks }: { checks: readonly CheckRecord[] }) {
  return (
    <div className="uptime-bars" aria-label="Recent check outcomes">
      {checks.slice(-24).map((c) => (
        <span
          key={c.id}
          title={`${new Date(c.checkedAt).toLocaleTimeString()} · ${c.latencyMs}ms · ${c.ok ? "OK" : c.error ?? "FAIL"}`}
          className={`ubar ${c.suppressedByMaintenance ? "maint" : c.ok ? "ok" : "fail"}`}
        />
      ))}
    </div>
  );
}
