import { AlertTriangle, CheckCircle2, Globe } from "lucide-react";
import type { PublicStatusSnapshot } from "@sentinel-ops/shared";

export function StatusPageView({ snapshot }: { snapshot: PublicStatusSnapshot }) {
  const bannerClass =
    snapshot.overallStatus === "operational"
      ? "status-banner ok"
      : snapshot.overallStatus === "degraded"
        ? "status-banner degraded"
        : "status-banner outage";
  const bannerText =
    snapshot.overallStatus === "operational"
      ? "All Systems Operational"
      : snapshot.overallStatus === "degraded"
        ? "Degraded Performance Detected"
        : "Active Service Outage";

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1><Globe size={18} /> {snapshot.title}</h1>
          <p className="subtitle">{snapshot.description}</p>
        </div>
        <span className="proto-pill">/api/public/status/{snapshot.slug}</span>
      </header>

      <div className={bannerClass}>
        {snapshot.overallStatus === "operational" ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
        <span>{bannerText}</span>
        <span className="mono-dim" style={{ marginLeft: "auto" }}>
          Updated {new Date(snapshot.updatedAt).toLocaleTimeString()}
        </span>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Core Components (90-Day History)</h2>
          <span className="mono-dim">{snapshot.components.length} services</span>
        </div>
        <div className="status-comp-list">
          {snapshot.components.map((c) => (
            <div key={c.id} className="status-comp">
              <div className="status-comp-top">
                <div className="title-row">
                  <strong>{c.name}</strong>
                  <span className="proto-pill">{c.protocol.toUpperCase()}</span>
                </div>
                <div className="title-row">
                  <span className="mono-dim">{c.uptimePct.toFixed(2)}% uptime · {c.p95LatencyMs}ms p95</span>
                  <span className={`status-pill st-${c.status}`}>{c.status.toUpperCase()}</span>
                </div>
              </div>
              <div className="bars-90" aria-label={`90 day uptime for ${c.name}`}>
                {c.dailyBuckets.map((b) => (
                  <span
                    key={b.date}
                    title={`${b.date}: ${b.uptimePct.toFixed(2)}% (${b.failedChecks}/${b.totalChecks} failed)`}
                    className={`bar90 ${b.failedChecks > 0 ? (b.uptimePct < 98 ? "down" : "deg") : b.totalChecks > 0 ? "ok" : "empty"}`}
                  />
                ))}
              </div>
              <div className="bars-legend">
                <span>90 days ago</span>
                <span>{c.uptimePct.toFixed(2)}% uptime</span>
                <span>Today</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="two-col-even">
        <section className="card">
          <h2>Scheduled Maintenance</h2>
          {snapshot.activeMaintenances.length === 0 ? (
            <div className="empty-state">No upcoming maintenance windows.</div>
          ) : (
            <div className="mini-list">
              {snapshot.activeMaintenances.map((m, idx) => (
                <div key={idx} className="mini-row">
                  <div>
                    <div className="mini-title">{m.name}</div>
                    <div className="mono-dim">{m.reason}</div>
                  </div>
                  <span className="mono-dim">{new Date(m.endsAt).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2>Recent Incident Updates</h2>
          <div className="mini-list">
            {snapshot.recentIncidents.map((i) => (
              <div key={i.id} className="mini-row">
                <div>
                  <div className="mini-title">{i.title}</div>
                  <div className="mono-dim">{i.severity.toUpperCase()} · {new Date(i.startedAt).toLocaleString()}</div>
                </div>
                <span className={`status-pill st-${i.status === "resolved" ? "up" : "down"}`}>{i.status.toUpperCase()}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
