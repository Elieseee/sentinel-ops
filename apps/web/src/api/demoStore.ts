import {
  calculateMttrMs,
  calculateUptimePct,
  deriveMonitorStatus,
  percentile,
  type CheckRecord,
  type CreateMonitorInput,
  type DashboardOverview,
  type Incident,
  type IncidentStatus,
  type MonitorWithStats,
  type WebhookTarget,
} from "@sentinel-ops/shared";

interface DemoData {
  monitors: Array<{
    id: string;
    name: string;
    url: string;
    method: "GET" | "HEAD";
    intervalSec: number;
    timeoutMs: number;
    expectedStatus: number;
    enabled: boolean;
    createdAt: string;
    baseLatency: number;
    checks: CheckRecord[];
  }>;
  incidents: Incident[];
  webhooks: WebhookTarget[];
}

function buildChecks(monitorId: string, baseLatency: number, downTail = 0, slowIdx = -1): CheckRecord[] {
  const now = Date.now();
  const out: CheckRecord[] = [];
  for (let i = 29; i >= 0; i--) {
    const isDown = downTail > 0 && i < downTail;
    const isSlow = i === slowIdx;
    const jitter = Math.sin(i * 1.7 + baseLatency) * 14;
    const latency = Math.max(12, Math.round(baseLatency + jitter + (isSlow ? 580 : 0)));
    out.push({
      id: `${monitorId}-c-${i}`,
      monitorId,
      ok: !isDown,
      statusCode: isDown ? 503 : 200,
      latencyMs: latency,
      error: isDown ? "Expected HTTP 200, received 503" : null,
      checkedAt: new Date(now - i * 30000).toISOString(),
    });
  }
  return out;
}

export class DemoStore {
  private data: DemoData;

  constructor() {
    const now = Date.now();
    this.data = {
      monitors: [
        {
          id: "m-edge",
          name: "Edge API Gateway",
          url: "https://api.sentinelops.dev/health",
          method: "GET",
          intervalSec: 30,
          timeoutMs: 5000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 14).toISOString(),
          baseLatency: 46,
          checks: buildChecks("m-edge", 46),
        },
        {
          id: "m-auth",
          name: "Auth & Token Service",
          url: "https://auth.sentinelops.dev/readyz",
          method: "GET",
          intervalSec: 30,
          timeoutMs: 5000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 12).toISOString(),
          baseLatency: 62,
          checks: buildChecks("m-auth", 62),
        },
        {
          id: "m-ai",
          name: "AI Embedding Inference",
          url: "https://ai.sentinelops.dev/v1/health",
          method: "GET",
          intervalSec: 60,
          timeoutMs: 8000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 9).toISOString(),
          baseLatency: 168,
          checks: buildChecks("m-ai", 168, 0, 0),
        },
        {
          id: "m-billing",
          name: "Stripe Billing Webhook",
          url: "https://billing.sentinelops.dev/hooks/ping",
          method: "GET",
          intervalSec: 30,
          timeoutMs: 5000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 7).toISOString(),
          baseLatency: 78,
          checks: buildChecks("m-billing", 78),
        },
        {
          id: "m-db",
          name: "PostgreSQL Read Replica",
          url: "https://db-probe.sentinelops.dev/status",
          method: "GET",
          intervalSec: 30,
          timeoutMs: 5000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 5).toISOString(),
          baseLatency: 34,
          checks: buildChecks("m-db", 34),
        },
        {
          id: "m-cdn",
          name: "Static Asset CDN",
          url: "https://cdn.sentinelops.dev/ping.txt",
          method: "HEAD",
          intervalSec: 60,
          timeoutMs: 4000,
          expectedStatus: 200,
          enabled: true,
          createdAt: new Date(now - 86400000 * 3).toISOString(),
          baseLatency: 22,
          checks: buildChecks("m-cdn", 22),
        },
      ],
      incidents: [
        {
          id: "inc-1",
          monitorId: "m-ai",
          monitorName: "AI Embedding Inference",
          userId: "demo",
          status: "open",
          title: "Elevated p95 latency on AI Embedding Inference",
          error: "Response latency exceeded 600ms SLO threshold (748ms).",
          startedAt: new Date(now - 6 * 60000).toISOString(),
          acknowledgedAt: null,
          resolvedAt: null,
        },
        {
          id: "inc-2",
          monitorId: "m-billing",
          monitorName: "Stripe Billing Webhook",
          userId: "demo",
          status: "resolved",
          title: "Stripe Billing Webhook returned HTTP 502",
          error: "Expected HTTP 200, received 502 Bad Gateway.",
          startedAt: new Date(now - 140 * 60000).toISOString(),
          acknowledgedAt: new Date(now - 137 * 60000).toISOString(),
          resolvedAt: new Date(now - 132 * 60000).toISOString(),
        },
      ],
      webhooks: [
        {
          id: "wh-1",
          userId: "demo",
          name: "Ops Slack Relay",
          url: "https://hooks.example.com/services/ops-alerts",
          secretPreview: "whs***89a",
          enabled: true,
          createdAt: new Date(now - 86400000 * 10).toISOString(),
        },
        {
          id: "wh-2",
          userId: "demo",
          name: "PagerDuty Escalation",
          url: "https://events.example.com/v2/enqueue",
          secretPreview: "pdy***41f",
          enabled: true,
          createdAt: new Date(now - 86400000 * 4).toISOString(),
        },
      ],
    };
  }

  getOverview(): DashboardOverview {
    const monitors: MonitorWithStats[] = this.data.monitors.map((m) => {
      const desc = [...m.checks].reverse();
      const lats = m.checks.map((c) => c.latencyMs);
      const avgLatencyMs =
        lats.length > 0 ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : 0;
      return {
        id: m.id,
        userId: "demo",
        name: m.name,
        url: m.url,
        method: m.method,
        intervalSec: m.intervalSec,
        timeoutMs: m.timeoutMs,
        expectedStatus: m.expectedStatus,
        expectedBody: null,
        enabled: m.enabled,
        createdAt: m.createdAt,
        status: deriveMonitorStatus(m, desc),
        uptimePct: calculateUptimePct(m.checks),
        avgLatencyMs,
        p95LatencyMs: percentile(lats, 95),
        lastCheck: desc[0] ?? null,
        recentChecks: m.checks,
      };
    });

    const p95s = monitors.filter((m) => m.p95LatencyMs > 0).map((m) => m.p95LatencyMs);
    const avgP95LatencyMs =
      p95s.length > 0 ? Math.round(p95s.reduce((a, b) => a + b, 0) / p95s.length) : 0;
    const globalUptimePct =
      monitors.length > 0
        ? Math.round((monitors.reduce((s, m) => s + m.uptimePct, 0) / monitors.length) * 100) / 100
        : 100;

    return {
      globalUptimePct,
      totalMonitors: monitors.length,
      upCount: monitors.filter((m) => m.status === "up").length,
      degradedCount: monitors.filter((m) => m.status === "degraded").length,
      downCount: monitors.filter((m) => m.status === "down").length,
      pausedCount: monitors.filter((m) => m.status === "paused").length,
      avgP95LatencyMs,
      openIncidents: this.data.incidents.filter((i) => i.status !== "resolved").length,
      mttrMs: calculateMttrMs(this.data.incidents),
      monitors,
      recentIncidents: this.data.incidents.slice(0, 8),
    };
  }

  tick(): void {
    for (const m of this.data.monitors) {
      if (!m.enabled) continue;
      const last = m.checks[m.checks.length - 1];
      if (!last?.ok) continue;
      const latency = Math.max(14, Math.round(m.baseLatency + (Math.random() - 0.45) * 26));
      m.checks = [
        ...m.checks.slice(1),
        {
          id: `${m.id}-c-${Date.now()}`,
          monitorId: m.id,
          ok: true,
          statusCode: m.expectedStatus,
          latencyMs: latency,
          error: null,
          checkedAt: new Date().toISOString(),
        },
      ];
    }
  }

  probe(monitorId: string, forceDown = false): void {
    const m = this.data.monitors.find((x) => x.id === monitorId);
    if (!m) return;
    const latency = forceDown ? 5000 : Math.max(15, Math.round(m.baseLatency + Math.random() * 25));
    const check: CheckRecord = {
      id: `${m.id}-p-${Date.now()}`,
      monitorId: m.id,
      ok: !forceDown,
      statusCode: forceDown ? 503 : m.expectedStatus,
      latencyMs: latency,
      error: forceDown ? "Simulated outage: HTTP 503 Service Unavailable" : null,
      checkedAt: new Date().toISOString(),
    };
    m.checks = [...m.checks.slice(1), check];

    if (forceDown) {
      const existing = this.data.incidents.find(
        (i) => i.monitorId === m.id && i.status !== "resolved",
      );
      if (!existing) {
        this.data.incidents.unshift({
          id: `inc-${Date.now()}`,
          monitorId: m.id,
          monitorName: m.name,
          userId: "demo",
          status: "open",
          title: `${m.name} is unreachable`,
          error: check.error ?? "Check failed",
          startedAt: new Date().toISOString(),
          acknowledgedAt: null,
          resolvedAt: null,
        });
      }
    } else {
      const now = new Date().toISOString();
      this.data.incidents = this.data.incidents.map((i) =>
        i.monitorId === m.id && i.status !== "resolved"
          ? { ...i, status: "resolved", resolvedAt: now }
          : i,
      );
    }
  }

  addMonitor(input: CreateMonitorInput): void {
    const id = `m-${Date.now().toString(36)}`;
    this.data.monitors.unshift({
      id,
      name: input.name,
      url: input.url,
      method: input.method ?? "GET",
      intervalSec: input.intervalSec ?? 30,
      timeoutMs: input.timeoutMs ?? 5000,
      expectedStatus: input.expectedStatus ?? 200,
      enabled: true,
      createdAt: new Date().toISOString(),
      baseLatency: 55,
      checks: buildChecks(id, 55),
    });
  }

  toggleMonitor(id: string): void {
    this.data.monitors = this.data.monitors.map((m) =>
      m.id === id ? { ...m, enabled: !m.enabled } : m,
    );
  }

  deleteMonitor(id: string): void {
    this.data.monitors = this.data.monitors.filter((m) => m.id !== id);
    this.data.incidents = this.data.incidents.filter((i) => i.monitorId !== id);
  }

  listIncidents(status?: IncidentStatus): Incident[] {
    return status ? this.data.incidents.filter((i) => i.status === status) : [...this.data.incidents];
  }

  updateIncident(id: string, status: IncidentStatus): void {
    const now = new Date().toISOString();
    this.data.incidents = this.data.incidents.map((i) =>
      i.id === id
        ? {
            ...i,
            status,
            acknowledgedAt: status === "acknowledged" ? i.acknowledgedAt ?? now : i.acknowledgedAt,
            resolvedAt: status === "resolved" ? now : null,
          }
        : i,
    );
  }

  listWebhooks(): WebhookTarget[] {
    return [...this.data.webhooks];
  }

  addWebhook(name: string, url: string, secret: string): void {
    const masked = secret.length > 6 ? `${secret.slice(0, 3)}***${secret.slice(-3)}` : "***";
    this.data.webhooks.unshift({
      id: `wh-${Date.now().toString(36)}`,
      userId: "demo",
      name,
      url,
      secretPreview: masked,
      enabled: true,
      createdAt: new Date().toISOString(),
    });
  }

  deleteWebhook(id: string): void {
    this.data.webhooks = this.data.webhooks.filter((w) => w.id !== id);
  }
}
