import type { SloSnapshot } from "@sentinel-ops/shared";

export function SloBadge({ slo }: { slo: SloSnapshot }) {
  const color = slo.status === "healthy" ? "emerald" : slo.status === "warning" ? "amber" : "rose";
  return (
    <div className="slo-wrap">
      <div className="slo-top">
        <span className={`pill pill-${color}`}>{slo.status.toUpperCase()}</span>
        <span className="mono-dim">{slo.burnRate.toFixed(1)}× burn</span>
      </div>
      <div className="slo-track" role="progressbar" aria-valuenow={slo.errorBudgetRemainingPct} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={`slo-fill bg-${color}`}
          style={{ width: `${Math.max(4, Math.min(100, slo.errorBudgetRemainingPct))}%` }}
        />
      </div>
    </div>
  );
}
