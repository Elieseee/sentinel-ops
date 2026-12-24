import {
  Activity,
  AlertTriangle,
  BookOpen,
  LayoutDashboard,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Webhook,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CreateMonitorInput,
  DashboardOverview,
  Incident,
  IncidentStatus,
  WebhookTarget,
} from "@sentinel-ops/shared";
import { DemoStore } from "./api/demoStore";

type NavView = "overview" | "monitors" | "incidents" | "webhooks" | "docs";

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "—";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  return `${(mins / 60).toFixed(1)}h`;
}

export function App() {
  const storeRef = useRef(new DemoStore());
  const [view, setView] = useState<NavView>("overview");
  const [overview, setOverview] = useState<DashboardOverview>(() => storeRef.current.getOverview());
  const [webhooks, setWebhooks] = useState<WebhookTarget[]>(() => storeRef.current.listWebhooks());
  const [incFilter, setIncFilter] = useState<IncidentStatus | "all">("all");
  const [addOpen, setAddOpen] = useState(false);

  // Add Monitor form
  const [mName, setMName] = useState("");
  const [mUrl, setMUrl] = useState("https://");
  const [mMethod, setMMethod] = useState<"GET" | "HEAD">("GET");
  const [mExpected, setMExpected] = useState(200);

  // Add Webhook form + HMAC tester
  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("https://");
  const [whSecret, setWhSecret] = useState("sentinel-webhook-demo-key");
  const [testPayload, setTestPayload] = useState(
    '{"event":"incident.opened","monitor":"Edge API Gateway"}',
  );
  const [testSig, setTestSig] = useState("");

  const refresh = useCallback(() => {
    setOverview(storeRef.current.getOverview());
    setWebhooks(storeRef.current.listWebhooks());
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      storeRef.current.tick();
      refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let active = true;
    const ts = "2026-12-24T20:00:00Z";
    void hmacSha256Hex(whSecret || "default", `${ts}.${testPayload}`).then((hex) => {
      if (active) setTestSig(`sha256=${hex}`);
    });
    return () => {
      active = false;
    };
  }, [whSecret, testPayload]);

  const incidents: Incident[] = useMemo(
    () => storeRef.current.listIncidents(incFilter === "all" ? undefined : incFilter),
    [incFilter, overview],
  );

  function handleAddMonitor(e: React.FormEvent) {
    e.preventDefault();
    if (!mName.trim() || !mUrl.trim().startsWith("http")) return;
    const input: CreateMonitorInput = {
      name: mName.trim(),
      url: mUrl.trim(),
      method: mMethod,
      expectedStatus: mExpected,
    };
    storeRef.current.addMonitor(input);
    setMName("");
    setMUrl("https://");
    setAddOpen(false);
    refresh();
  }

  function handleAddWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!whName.trim() || !whUrl.trim().startsWith("http") || whSecret.length < 8) return;
    storeRef.current.addWebhook(whName.trim(), whUrl.trim(), whSecret);
    setWhName("");
    setWhUrl("https://");
    refresh();
  }

  const navItems: ReadonlyArray<{ id: NavView; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard size={15} /> },
    { id: "monitors", label: "Monitors", icon: <Activity size={15} /> },
    {
      id: "incidents",
      label: "Incidents",
      icon: <AlertTriangle size={15} />,
      badge: overview.openIncidents || undefined,
    },
    { id: "webhooks", label: "Webhooks", icon: <Webhook size={15} /> },
    { id: "docs", label: "API & Docker", icon: <BookOpen size={15} /> },
  ];

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div>
          <div className="brand">
            <ShieldCheck size={24} color="#34d399" />
            <div>
              <div className="brand-name">SentinelOps</div>
              <div className="brand-sub">v1.0.0 · OBSERVABILITY</div>
            </div>
          </div>

          <nav className="nav-list" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`nav-btn ${view === item.id ? "active" : ""}`}
                onClick={() => setView(item.id)}
              >
                <span className="nav-btn-left">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
              </button>
            ))}
          </nav>
        </div>

        <div className="mode-card">
          <div className="mode-pill">
            <span className="mode-dot" />
            INTERACTIVE DEMO
          </div>
          <p className="mode-desc">
            Running client-side simulation. Launch with Docker to attach the real Node 22 SQLite
            API, JWT auth &amp; SSE stream.
          </p>
        </div>
      </aside>

      <main className="main-content">
        {view === "overview" && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">Service Health Overview</h1>
                <p className="page-sub">
                  Real-time uptime timelines, SLO latency percentiles &amp; automated incident
                  lifecycle.
                </p>
              </div>
              <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
                <Plus size={14} /> Add Monitor
              </button>
            </header>

            <section className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-k">Global Uptime</div>
                <div className="kpi-v" style={{ color: "#34d399" }}>
                  {overview.globalUptimePct.toFixed(2)}%
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-k">Operational</div>
                <div className="kpi-v">
                  {overview.upCount}/{overview.totalMonitors}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-k">Avg p95 Latency</div>
                <div className="kpi-v" style={{ color: "#22d3ee" }}>
                  {overview.avgP95LatencyMs} ms
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-k">Open Incidents</div>
                <div
                  className="kpi-v"
                  style={{ color: overview.openIncidents > 0 ? "#f43f5e" : "#34d399" }}
                >
                  {overview.openIncidents}
                </div>
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Monitored Endpoints (Last 30 Checks)</h2>
                <span className="mono" style={{ fontSize: 11, color: "#64748b" }}>
                  Auto-probing every 4s
                </span>
              </div>
              {overview.monitors.map((m) => (
                <div key={m.id} className="monitor-row">
                  <div className="monitor-top">
                    <div className="monitor-name-wrap">
                      <span className={`pill pill-${m.status}`}>{m.status}</span>
                      <div>
                        <div className="monitor-name">{m.name}</div>
                        <div className="monitor-url">
                          {m.method} {m.url}
                        </div>
                      </div>
                    </div>
                    <div className="action-row">
                      <div className="monitor-stats">
                        <span>{m.uptimePct.toFixed(2)}%</span>
                        <span>p95 {m.p95LatencyMs}ms</span>
                      </div>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          storeRef.current.probe(m.id, false);
                          refresh();
                        }}
                      >
                        <RefreshCw size={12} /> Probe
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          storeRef.current.probe(m.id, true);
                          refresh();
                        }}
                      >
                        <Zap size={12} /> Simulate Outage
                      </button>
                    </div>
                  </div>
                  <div className="uptime-strip" aria-label={`${m.name} uptime history`}>
                    {m.recentChecks.map((c) => {
                      const cls = !c.ok ? "down" : c.latencyMs >= 600 ? "slow" : "";
                      return (
                        <div
                          key={c.id}
                          className={`uptime-bar ${cls}`}
                          title={`${c.ok ? "HTTP " + (c.statusCode ?? 200) : "FAIL"} · ${c.latencyMs}ms`}
                        />
                      );
                    })}
                  </div>
                  <div className="uptime-meta">
                    <span>15m ago</span>
                    <span>avg {m.avgLatencyMs}ms</span>
                    <span>now</span>
                  </div>
                </div>
              ))}
            </section>
          </>
        )}

        {view === "monitors" && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">Monitors</h1>
                <p className="page-sub">Manage HTTP probes, intervals, and expected status codes.</p>
              </div>
              <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
                <Plus size={14} /> Add Monitor
              </button>
            </header>
            <section className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Service</th>
                      <th>Endpoint</th>
                      <th>Uptime</th>
                      <th>p95</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.monitors.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <span className={`pill pill-${m.status}`}>{m.status}</span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{m.name}</td>
                        <td className="mono" style={{ color: "#94a3b8" }}>
                          {m.method} {m.url}
                        </td>
                        <td className="mono">{m.uptimePct.toFixed(2)}%</td>
                        <td className="mono">{m.p95LatencyMs} ms</td>
                        <td>
                          <div className="action-row">
                            <button
                              className="btn btn-sm"
                              onClick={() => {
                                storeRef.current.toggleMonitor(m.id);
                                refresh();
                              }}
                            >
                              {m.enabled ? <Pause size={12} /> : <Play size={12} />}
                              {m.enabled ? "Pause" : "Resume"}
                            </button>
                            <button
                              className="btn btn-sm btn-danger"
                              onClick={() => {
                                storeRef.current.deleteMonitor(m.id);
                                refresh();
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {view === "incidents" && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">Incidents &amp; MTTR</h1>
                <p className="page-sub">
                  Mean Time To Recovery: <strong className="mono">{formatDuration(overview.mttrMs)}</strong>
                </p>
              </div>
              <div className="filter-pills" role="tablist">
                {(["all", "open", "acknowledged", "resolved"] as const).map((status) => (
                  <button
                    key={status}
                    className={`filter-pill ${incFilter === status ? "active" : ""}`}
                    onClick={() => setIncFilter(status)}
                  >
                    {status[0].toUpperCase() + status.slice(1)}
                  </button>
                ))}
              </div>
            </header>

            <section className="card">
              {incidents.length === 0 ? (
                <p style={{ color: "#64748b" }}>No incidents match the selected filter.</p>
              ) : (
                incidents.map((inc) => (
                  <div key={inc.id} className="incident-card">
                    <div>
                      <div className="incident-title">
                        <span className={`pill pill-${inc.status}`}>{inc.status}</span>
                        {inc.title}
                      </div>
                      <div className="incident-err">{inc.error}</div>
                    </div>
                    <div className="action-row">
                      {inc.status === "open" && (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            storeRef.current.updateIncident(inc.id, "acknowledged");
                            refresh();
                          }}
                        >
                          Acknowledge
                        </button>
                      )}
                      {inc.status !== "resolved" && (
                        <button
                          className="btn btn-sm btn-success"
                          onClick={() => {
                            storeRef.current.updateIncident(inc.id, "resolved");
                            refresh();
                          }}
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </>
        )}

        {view === "webhooks" && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">Signed Webhooks</h1>
                <p className="page-sub">
                  Every alert delivery is signed with HMAC-SHA256 (`X-Sentinel-Signature-256`).
                </p>
              </div>
            </header>

            <section className="card">
              <h2 className="card-title">Configured Targets</h2>
              {webhooks.map((wh) => (
                <div key={wh.id} className="incident-card">
                  <div>
                    <div className="incident-title">
                      <span className="pill pill-up">ACTIVE</span> {wh.name}
                    </div>
                    <div className="incident-err">
                      {wh.url} · secret: {wh.secretPreview}
                    </div>
                  </div>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => {
                      storeRef.current.deleteWebhook(wh.id);
                      refresh();
                    }}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              ))}
              <form className="form-grid" onSubmit={handleAddWebhook}>
                <div className="field">
                  <label>Name</label>
                  <input
                    className="input"
                    placeholder="Discord Alerts"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Target URL</label>
                  <input
                    className="input"
                    value={whUrl}
                    onChange={(e) => setWhUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Signing Secret (8+ chars)</label>
                  <input
                    className="input"
                    value={whSecret}
                    onChange={(e) => setWhSecret(e.target.value)}
                  />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" type="submit">
                    <Plus size={14} /> Add Webhook
                  </button>
                </div>
              </form>
            </section>

            <section className="card">
              <h2 className="card-title">Live HMAC-SHA256 Signature Verifier</h2>
              <textarea
                className="textarea"
                aria-label="Webhook test payload"
                value={testPayload}
                onChange={(e) => setTestPayload(e.target.value)}
              />
              <div className="code-block">X-Sentinel-Signature-256: {testSig || "computing..."}</div>
            </section>
          </>
        )}

        {view === "docs" && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">API &amp; Self-Hosting</h1>
                <p className="page-sub">
                  Zero-dependency Node.js 22 backend + SQLite WAL + Docker Compose.
                </p>
              </div>
            </header>
            <section className="card">
              <h2 className="card-title">Deploy Locally with Docker</h2>
              <pre className="code-block">
                {"git clone https://github.com/Elieseee/sentinel-ops.git\ncd sentinel-ops\ndocker compose up --build\n# Open http://localhost:4000"}
              </pre>
            </section>
            <section className="card">
              <h2 className="card-title">REST &amp; SSE Endpoints (OpenAPI 3.1)</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th>Path</th>
                      <th>Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ["GET", "/api/health", "Service health & version check"],
                      ["POST", "/api/auth/register", "Create user account & return HS256 JWT"],
                      ["POST", "/api/auth/login", "Verify scrypt password hash & return JWT"],
                      ["GET", "/api/overview", "Global uptime, p95 latency & recent incidents"],
                      ["POST", "/api/monitors", "Create an HTTP/HEAD uptime monitor"],
                      ["POST", "/api/monitors/:id/probe", "Run immediate probe & trigger lifecycle"],
                      ["PATCH", "/api/incidents/:id", "Acknowledge or resolve an open incident"],
                      ["POST", "/api/webhooks", "Register HMAC-SHA256 signed webhook target"],
                      ["GET", "/api/stream", "Real-time Server-Sent Events stream"],
                    ].map(([m, path, desc]) => (
                      <tr key={`${m}-${path}`}>
                        <td>
                          <span className={`method-badge m-${m.toLowerCase()}`}>{m}</span>
                        </td>
                        <td className="mono">{path}</td>
                        <td style={{ color: "#94a3b8" }}>{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      {addOpen && (
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-monitor-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAddMonitor}
          >
            <h2 id="add-monitor-title" className="card-title">
              Add HTTP Monitor
            </h2>
            <div className="field">
              <label>Service Name</label>
              <input
                className="input"
                placeholder="Payments API"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Endpoint URL</label>
              <input
                className="input"
                value={mUrl}
                onChange={(e) => setMUrl(e.target.value)}
                required
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Method</label>
                <select
                  className="input"
                  value={mMethod}
                  onChange={(e) => setMMethod(e.target.value as "GET" | "HEAD")}
                >
                  <option value="GET">GET</option>
                  <option value="HEAD">HEAD</option>
                </select>
              </div>
              <div className="field">
                <label>Expected HTTP Status</label>
                <input
                  className="input"
                  type="number"
                  min={100}
                  max={599}
                  value={mExpected}
                  onChange={(e) => setMExpected(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="action-row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" type="button" onClick={() => setAddOpen(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="submit">
                Create Monitor
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
