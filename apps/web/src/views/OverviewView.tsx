import { Plus, RefreshCw, Zap } from "lucide-react";
import type { DashboardOverview } from "@sentinel-ops/shared";
import { SloBadge } from "../components/SloBadge";
import { SparklineChart } from "../components/SparklineChart";

interface OverviewViewProps {
  overview: DashboardOverview;
  stream: Array<{ id: string; text: string; kind: "ok" | "err" | "info"; ts: string }>;
  onOpenNew: () => void;
  onProbe: (id: string, fail: boolean) => void;
  onInspectMonitor: (id: string) => void;
  onOpenIncidents: () => void;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "—";
  const mins = Math.round(ms / 60000);
  return mins < 60 ? `${mins}m` : `${(mins / 60).toFixed(1)}h`;
}

export function OverviewView({
  overview,
  stream,
  onOpenNew,
  onProbe,
  onInspectMonitor,
  onOpenIncidents,
}: OverviewViewProps) {
  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>Operations Overview</h1>
          <p className="subtitle">Multi-protocol telemetry, SLO error budgets, and live incident response.</p>
        </div>
        <button className="btn-primary" onClick={onOpenNew}>
          <Plus size={15} /> Add Monitor
        </button>
      </header>

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Global Uptime</div>
          <div className="kpi-value emerald">{overview.globalUptimePct.toFixed(2)}%</div>
          <div className="kpi-meta">{overview.globalSloHealthy}/{overview.totalMonitors} SLOs healthy</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Avg Latency (p95 / p99)</div>
          <div className="kpi-value">{overview.avgP95LatencyMs}ms <span className="kpi-sub">/ {overview.avgP99LatencyMs}ms</span></div>
          <div className="kpi-meta">Rolling 30-check window</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Open Incidents / MTTR</div>
          <div className={`kpi-value ${overview.openIncidents > 0 ? "rose" : ""}`}>{overview.openIncidents} <span className="kpi-sub">/ {formatDuration(overview.mttrMs)}</span></div>
          <div className="kpi-meta">{overview.downCount} down · {overview.degradedCount} degraded</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Webhook Delivery Rate</div>
          <div className={`kpi-value ${overview.deadLetterCount > 0 ? "amber" : "cyan"}`}>{overview.webhookDeliveryRatePct}%</div>
          <div className="kpi-meta">DLQ queue: {overview.deadLetterCount} failed</div>
        </div>
      </section>

      <div className="two-col-main">
        <section className="card">
          <div className="card-head">
            <h2>Fleet Health Matrix</h2>
            <span className="mono-dim">{overview.totalMonitors} active monitors</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Proto</th>
                  <th>Status</th>
                  <th>Uptime / p95</th>
                  <th>SLO Budget</th>
                  <th>Latency</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {overview.monitors.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <button className="link-strong" onClick={() => onInspectMonitor(m.id)}>
                        {m.name}
                      </button>
                      <div className="mono-dim">{m.target}</div>
                    </td>
                    <td><span className="proto-pill">{m.protocol.toUpperCase()}</span></td>
                    <td><span className={`status-pill st-${m.status}`}>{m.status.toUpperCase()}</span></td>
                    <td className="num">
                      {m.uptimePct.toFixed(1)}%
                      <div className="mono-dim">{m.p95LatencyMs}ms p95</div>
                    </td>
                    <td><SloBadge slo={m.slo} /></td>
                    <td><SparklineChart checks={m.recentChecks} height={30} /></td>
                    <td>
                      <div className="row-actions">
                        <button className="btn-xs" title="Probe OK" onClick={() => onProbe(m.id, false)}>
                          <RefreshCw size={12} />
                        </button>
                        <button className="btn-xs danger" title="Simulate outage" onClick={() => onProbe(m.id, true)}>
                          <Zap size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="side-stack">
          <section className="card">
            <div className="card-head">
              <h2>Recent Incidents</h2>
              <button className="link-btn" onClick={onOpenIncidents}>View all</button>
            </div>
            <div className="mini-list">
              {overview.recentIncidents.slice(0, 4).map((inc) => (
                <div key={inc.id} className="mini-row">
                  <div>
                    <div className="mini-title">{inc.title}</div>
                    <div className="mono-dim">{inc.severity.toUpperCase()} · {new Date(inc.startedAt).toLocaleTimeString()}</div>
                  </div>
                  <span className={`status-pill st-${inc.status === "resolved" ? "up" : inc.status === "acknowledged" ? "degraded" : "down"}`}>
                    {inc.status.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Live Event Stream</h2>
              <span className="live-dot" />
            </div>
            <div className="stream-list">
              {stream.slice(0, 8).map((item) => (
                <div key={item.id} className={`stream-row ${item.kind}`}>
                  <span className="mono-dim">{item.ts}</span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
