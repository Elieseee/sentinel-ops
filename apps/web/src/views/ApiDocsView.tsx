const SAMPLE_YAML = `version: 1
monitors:
  - name: "Edge API Gateway"
    protocol: http
    target: "https://api.example.com/health"
    intervalSec: 30
    expectedStatus: 200
    failureThreshold: 2
    sloTargetPct: 99.95
    tags: [edge, critical]

  - name: "PostgreSQL Primary"
    protocol: tcp
    target: "db.internal:5432"
    sloTargetPct: 99.99

  - name: "Ingress TLS Certificate"
    protocol: tls
    target: "api.example.com:443"
    intervalSec: 3600`;

const SAMPLE_CLI = `# Initialize, validate, plan, and apply Monitoring-as-Code
npx sentinel init -f sentinel.yaml
npx sentinel validate -f sentinel.yaml
npx sentinel plan -f sentinel.yaml --prune
npx sentinel apply -f sentinel.yaml --prune

# Manage incidents & replay DLQ webhooks
npx sentinel status
npx sentinel incidents postmortem <incident-id>
npx sentinel webhooks dlq
npx sentinel webhooks replay <delivery-id>`;

const SAMPLE_METRICS = `# HELP sentinel_uptime_seconds Process uptime in seconds.
# TYPE sentinel_uptime_seconds gauge
sentinel_uptime_seconds 4128.42
# TYPE sentinel_http_requests_total counter
sentinel_http_requests_total{method="GET",route="/api/overview",status="200"} 1842
sentinel_probes_total{protocol="http",result="ok"} 9421
sentinel_probes_total{protocol="tcp",result="ok"} 3140
sentinel_webhooks_total{status="delivered"} 48`;

const ENDPOINTS: Array<[string, string, string]> = [
  ["GET", "/api/health · /api/ready · /metrics", "Health, schema readiness, Prometheus metrics"],
  ["POST", "/api/auth/register · /login · /logout", "scrypt + HS256 JWT with jti revocation"],
  ["GET/POST", "/api/monitors · /api/apply", "Multi-protocol CRUD & declarative YAML sync"],
  ["POST", "/api/monitors/:id/probe", "Trigger immediate HTTP/TCP/DNS/TLS check"],
  ["GET/POST", "/api/incidents/:id/postmortem", "Timeline notes & Markdown post-mortem"],
  ["GET/POST", "/api/webhooks/deliveries/:id/replay", "DLQ inspection & manual replay"],
  ["GET", "/api/public/status/:slug", "Unauthenticated public 90-day Status Page API"],
  ["GET/POST", "/api/keys · /api/audit", "Scoped API keys & immutable audit trail"],
];

export function ApiDocsView() {
  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>API, SDK &amp; Monitoring-as-Code CLI</h1>
          <p className="subtitle">Declarative YAML sync, typed TypeScript SDK, Prometheus exposition, and OpenAPI 3.1 contract.</p>
        </div>
      </header>

      <div className="two-col-even">
        <section className="card">
          <h2>sentinel.yaml (Monitoring-as-Code)</h2>
          <pre className="code-block">{SAMPLE_YAML}</pre>
        </section>
        <section className="card">
          <h2>CLI Workflow</h2>
          <pre className="code-block">{SAMPLE_CLI}</pre>
        </section>
      </div>

      <div className="two-col-even">
        <section className="card">
          <h2>REST API Reference (v2.0)</h2>
          <div className="endpoint-list">
            {ENDPOINTS.map(([method, path, desc]) => (
              <div key={path} className="endpoint-row">
                <span className="proto-pill">{method}</span>
                <div>
                  <div className="mono">{path}</div>
                  <div className="mono-dim">{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <h2>Prometheus /metrics Sample</h2>
          <pre className="code-block">{SAMPLE_METRICS}</pre>
        </section>
      </div>
    </div>
  );
}
