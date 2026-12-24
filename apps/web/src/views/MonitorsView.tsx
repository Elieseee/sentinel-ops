import { useMemo, useState } from "react";
import { Pause, Play, Plus, RefreshCw, Search, Trash2, Zap } from "lucide-react";
import type { MonitorProtocol, MonitorWithStats } from "@sentinel-ops/shared";
import { SloBadge } from "../components/SloBadge";
import { SparklineChart, UptimeBars } from "../components/SparklineChart";

interface MonitorsViewProps {
  monitors: MonitorWithStats[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenNew: () => void;
  onToggle: (id: string) => void;
  onProbe: (id: string, fail: boolean) => void;
  onDelete: (id: string) => void;
}

const PROTO_FILTERS: Array<MonitorProtocol | "all"> = ["all", "http", "tcp", "dns", "tls"];

export function MonitorsView({
  monitors,
  selectedId,
  onSelect,
  onOpenNew,
  onToggle,
  onProbe,
  onDelete,
}: MonitorsViewProps) {
  const [proto, setProto] = useState<MonitorProtocol | "all">("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return monitors.filter((m) => {
      if (proto !== "all" && m.protocol !== proto) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.target.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [monitors, proto, query]);

  const active = filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>Monitors</h1>
          <p className="subtitle">Inspect HTTP, TCP, DNS, and TLS probes, percentiles, assertions, and anti-flapping thresholds.</p>
        </div>
        <button className="btn-primary" onClick={onOpenNew}>
          <Plus size={15} /> Add Monitor
        </button>
      </header>

      <div className="toolbar">
        <div className="search-box">
          <Search size={14} color="#94a3b8" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter monitors by name or target…" />
        </div>
        <div className="pill-group">
          {PROTO_FILTERS.map((p) => (
            <button key={p} className={`filter-pill ${proto === p ? "active" : ""}`} onClick={() => setProto(p)}>
              {p.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="split-pane">
        <div className="card list-pane">
          {filtered.map((m) => (
            <button key={m.id} className={`list-item ${active?.id === m.id ? "active" : ""}`} onClick={() => onSelect(m.id)}>
              <div>
                <div className="list-item-title">
                  <span className="proto-pill">{m.protocol.toUpperCase()}</span> {m.name}
                </div>
                <div className="mono-dim">{m.target}</div>
              </div>
              <div className="list-item-right">
                <span className={`status-pill st-${m.status}`}>{m.status.toUpperCase()}</span>
                <span className="mono-dim">{m.p95LatencyMs}ms</span>
              </div>
            </button>
          ))}
          {filtered.length === 0 && <div className="empty-state">No monitors match your filters.</div>}
        </div>

        <div className="card detail-pane">
          {!active ? (
            <div className="empty-state">Select a monitor to inspect probe telemetry.</div>
          ) : (
            <div className="detail-stack">
              <div className="detail-head">
                <div>
                  <div className="title-row">
                    <h2>{active.name}</h2>
                    <span className={`status-pill st-${active.status}`}>{active.status.toUpperCase()}</span>
                  </div>
                  <div className="mono-dim">{active.protocol.toUpperCase()} · {active.target} · {active.region}</div>
                </div>
                <div className="row-actions">
                  <button className="btn-xs" onClick={() => onProbe(active.id, false)} title="Run probe">
                    <RefreshCw size={13} /> Probe
                  </button>
                  <button className="btn-xs danger" onClick={() => onProbe(active.id, true)} title="Simulate failure">
                    <Zap size={13} /> Outage
                  </button>
                  <button className="btn-xs" onClick={() => onToggle(active.id)}>
                    {active.enabled ? <Pause size={13} /> : <Play size={13} />}
                    {active.enabled ? "Pause" : "Resume"}
                  </button>
                  <button className="btn-xs danger" onClick={() => onDelete(active.id)} title="Delete monitor">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="metrics-strip">
                <div className="metric-box"><span>Uptime</span><strong>{active.uptimePct.toFixed(2)}%</strong></div>
                <div className="metric-box"><span>p50</span><strong>{active.p50LatencyMs}ms</strong></div>
                <div className="metric-box"><span>p95</span><strong>{active.p95LatencyMs}ms</strong></div>
                <div className="metric-box"><span>p99</span><strong>{active.p99LatencyMs}ms</strong></div>
                <div className="metric-box"><span>Flap Threshold</span><strong>{active.failureThreshold} fails</strong></div>
              </div>

              <div>
                <div className="section-label">Latency Trend &amp; Check History</div>
                <div className="chart-row">
                  <SparklineChart checks={active.recentChecks} height={54} />
                  <UptimeBars checks={active.recentChecks} />
                </div>
              </div>

              <div className="slo-box">
                <div className="section-label">SLO Target ({active.sloTargetPct}%)</div>
                <SloBadge slo={active.slo} />
              </div>

              {active.lastCheck?.tlsDaysRemaining !== null && active.lastCheck?.tlsDaysRemaining !== undefined && (
                <div className="info-banner">
                  TLS Certificate valid for <strong>{active.lastCheck.tlsDaysRemaining} days</strong>.
                </div>
              )}

              <div>
                <div className="section-label">Tags &amp; Latest Assertion Results</div>
                <div className="tag-row">
                  {active.tags.map((t) => <span key={t} className="tag-chip">#{t}</span>)}
                </div>
                <div className="assertion-list">
                  {(active.lastCheck?.assertionResults ?? []).map((a, idx) => (
                    <div key={idx} className={`assertion-row ${a.passed ? "ok" : "fail"}`}>
                      <span>{a.passed ? "PASS" : "FAIL"}</span>
                      <span>{a.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
