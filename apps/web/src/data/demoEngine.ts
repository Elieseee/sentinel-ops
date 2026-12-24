import {
  buildDailyUptimeBuckets,
  calculateMttrMs,
  calculateSloSnapshot,
  calculateUptimePct,
  computeConsecutiveFailures,
  deriveMonitorStatus,
  generatePostMortem,
  percentile,
  type ApiKeyRecord,
  type ApiKeyScope,
  type AuditLogEntry,
  type CheckRecord,
  type CreateMonitorInput,
  type DashboardOverview,
  type EscalationPolicy,
  type Incident,
  type IncidentEvent,
  type IncidentStatus,
  type MaintenanceWindow,
  type Monitor,
  type MonitorProtocol,
  type MonitorWithStats,
  type PostMortemReport,
  type PublicStatusSnapshot,
  type WebhookDelivery,
  type WebhookTarget,
} from "@sentinel-ops/shared";

let seq = 1;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function seededChecks(
  monitorId: string,
  protocol: MonitorProtocol,
  baseLatency: number,
  count: number,
  failAt: number[] = [],
  tlsDays: number | null = null,
): CheckRecord[] {
  const now = Date.now();
  const list: CheckRecord[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const ok = !failAt.includes(i);
    const jitter = ((i * 17 + baseLatency) % 19) - 9;
    list.push({
      id: uid("chk"),
      monitorId,
      protocol,
      region: "eu-west-1",
      ok,
      statusCode: protocol === "http" ? (ok ? 200 : 503) : null,
      latencyMs: Math.max(4, ok ? baseLatency + jitter : baseLatency * 4 + 280),
      tlsDaysRemaining: tlsDays,
      assertionResults: [
        {
          assertion:
            protocol === "http"
              ? { type: "status", expected: 200 }
              : protocol === "tls"
                ? { type: "tls_days_gt", expected: 14 }
                : { type: "latency_lt", expected: 500 },
          passed: ok,
          actual: protocol === "http" ? (ok ? 200 : 503) : tlsDays ?? baseLatency + jitter,
          message: ok ? "Assertion passed" : "Check failed threshold",
        },
      ],
      suppressedByMaintenance: false,
      error: ok ? null : protocol === "http" ? "Expected HTTP 200, received 503" : "Connection timeout",
      checkedAt: new Date(now - i * 4000).toISOString(),
    });
  }
  return list;
}

export class DemoEngine {
  private monitors: Monitor[] = [];
  private checks = new Map<string, CheckRecord[]>();
  private incidents: Incident[] = [];
  private events = new Map<string, IncidentEvent[]>();
  private webhooks: WebhookTarget[] = [];
  private deliveries: WebhookDelivery[] = [];
  private maintenances: MaintenanceWindow[] = [];
  private escalations: EscalationPolicy[] = [];
  private apiKeys: ApiKeyRecord[] = [];
  private auditLogs: AuditLogEntry[] = [];
  private eventStream: Array<{ id: string; text: string; kind: "ok" | "err" | "info"; ts: string }> = [];

  constructor() {
    this.seed();
  }

  private seed(): void {
    const now = new Date().toISOString();
    const defs: Array<Partial<Monitor> & { id: string; name: string; protocol: MonitorProtocol; target: string; baseLatency: number; failAt?: number[]; tlsDays?: number }> = [
      { id: "mon-edge", name: "Edge API Gateway", protocol: "http", target: "https://api.sentinel.internal/health", baseLatency: 44, sloTargetPct: 99.95, tags: ["edge", "critical"], failureThreshold: 2, failAt: [14] },
      { id: "mon-auth", name: "Auth Token Service", protocol: "http", target: "https://auth.sentinel.internal/readyz", baseLatency: 62, sloTargetPct: 99.9, tags: ["identity"], failureThreshold: 2 },
      { id: "mon-pg", name: "PostgreSQL Primary", protocol: "tcp", target: "pg-primary.eu-west:5432", baseLatency: 9, sloTargetPct: 99.99, tags: ["data", "critical"], failureThreshold: 1 },
      { id: "mon-redis", name: "Redis Rate Limiter", protocol: "tcp", target: "redis-cache.eu-west:6379", baseLatency: 6, sloTargetPct: 99.9, tags: ["cache"], failureThreshold: 2 },
      { id: "mon-dns", name: "Global DNS Zone", protocol: "dns", target: "api.sentinel.internal", baseLatency: 18, sloTargetPct: 99.95, tags: ["network"], failureThreshold: 2 },
      { id: "mon-tls", name: "Ingress TLS Certificate", protocol: "tls", target: "api.sentinel.internal:443", baseLatency: 48, sloTargetPct: 99.9, tags: ["security"], failureThreshold: 1, tlsDays: 68 },
    ];

    for (const d of defs) {
      const m: Monitor = {
        id: d.id,
        userId: "demo-user",
        name: d.name,
        protocol: d.protocol,
        url: d.target,
        target: d.target,
        method: "GET",
        headers: {},
        intervalSec: 30,
        timeoutMs: 5000,
        expectedStatus: 200,
        expectedBody: d.protocol === "http" ? "ok" : null,
        assertions: [],
        failureThreshold: d.failureThreshold ?? 2,
        recoveryThreshold: 1,
        sloTargetPct: d.sloTargetPct ?? 99.9,
        tags: d.tags ?? [],
        region: "eu-west-1",
        enabled: true,
        createdAt: now,
        updatedAt: now,
      };
      this.monitors.push(m);
      this.checks.set(m.id, seededChecks(m.id, m.protocol, d.baseLatency, 28, d.failAt ?? [], d.tlsDays ?? null));
    }

    const resolvedStart = new Date(Date.now() - 18 * 60_000).toISOString();
    const resolvedEnd = new Date(Date.now() - 12 * 60_000).toISOString();
    const inc: Incident = {
      id: "inc-seed-1",
      monitorId: "mon-edge",
      monitorName: "Edge API Gateway",
      userId: "demo-user",
      status: "resolved",
      severity: "sev2",
      title: "Edge API Gateway returned HTTP 503",
      error: "Expected HTTP 200, received 503",
      assignedTo: "oncall-primary",
      escalationLevel: 1,
      rootCause: null,
      impactSummary: null,
      postmortemMd: null,
      startedAt: resolvedStart,
      acknowledgedAt: new Date(Date.now() - 16 * 60_000).toISOString(),
      resolvedAt: resolvedEnd,
    };
    this.incidents.push(inc);
    this.events.set(inc.id, [
      { id: uid("evt"), incidentId: inc.id, kind: "opened", actor: "sentinel-prober", message: "Expected HTTP 200, received 503", createdAt: resolvedStart },
      { id: uid("evt"), incidentId: inc.id, kind: "acknowledged", actor: "elies@sentinel.dev", message: "Investigating upstream pod rollout.", createdAt: new Date(Date.now() - 16 * 60_000).toISOString() },
      { id: uid("evt"), incidentId: inc.id, kind: "resolved", actor: "sentinel-prober", message: "Service recovered after rollback.", createdAt: resolvedEnd },
    ]);

    this.webhooks = [
      { id: "wh-pager", userId: "demo-user", name: "PagerDuty Relay", url: "https://hooks.example.com/pager", secretPreview: "whk***f2a", eventTypes: ["incident.opened", "incident.resolved", "incident.escalated"], enabled: true, createdAt: now },
      { id: "wh-slack", userId: "demo-user", name: "Slack #ops-alerts", url: "https://hooks.example.com/slack", secretPreview: "whk***8c1", eventTypes: ["incident.opened", "incident.resolved"], enabled: true, createdAt: now },
    ];

    this.deliveries = [
      {
        id: "del-seed-dlq",
        webhookId: "wh-pager",
        webhookName: "PagerDuty Relay",
        userId: "demo-user",
        event: "incident.opened",
        status: "dead_letter",
        attempts: 5,
        maxAttempts: 5,
        nextRetryAt: null,
        lastStatusCode: 502,
        lastError: "HTTP 502 Bad Gateway",
        payload: JSON.stringify({ event: "incident.opened", monitor: "Edge API Gateway" }),
        createdAt: resolvedStart,
        updatedAt: now,
      },
      {
        id: "del-seed-ok",
        webhookId: "wh-slack",
        webhookName: "Slack #ops-alerts",
        userId: "demo-user",
        event: "incident.resolved",
        status: "delivered",
        attempts: 1,
        maxAttempts: 5,
        nextRetryAt: null,
        lastStatusCode: 200,
        lastError: null,
        payload: JSON.stringify({ event: "incident.resolved", monitor: "Edge API Gateway" }),
        createdAt: resolvedEnd,
        updatedAt: resolvedEnd,
      },
    ];

    this.maintenances = [
      {
        id: "mnt-seed-1",
        userId: "demo-user",
        name: "EU-West DB Minor Patch",
        monitorIds: ["mon-pg"],
        startsAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
        endsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
        reason: "Scheduled PostgreSQL minor upgrade",
        createdAt: now,
      },
    ];

    this.escalations = [
      {
        id: "esc-seed-1",
        userId: "demo-user",
        name: "Primary SRE On-Call",
        steps: [
          { delayMinutes: 0, target: "oncall-primary", channel: "oncall" },
          { delayMinutes: 5, target: "PagerDuty Relay", channel: "webhook" },
          { delayMinutes: 15, target: "sre-lead@sentinel.dev", channel: "email" },
        ],
        isDefault: true,
        createdAt: now,
      },
    ];

    this.apiKeys = [
      {
        id: "key-seed-ci",
        userId: "demo-user",
        name: "GitHub Actions CI Deploy",
        prefix: "sop_live_a4f9",
        scopes: ["monitors:read", "monitors:write"],
        lastUsedAt: now,
        revokedAt: null,
        createdAt: now,
      },
    ];

    this.auditLogs = [
      { id: uid("aud"), userId: "demo-user", actor: "system", action: "workspace.initialized", resource: "workspace", resourceId: "demo-user", metadata: { version: "2.0.0" }, createdAt: now },
      { id: uid("aud"), userId: "demo-user", actor: "elies@sentinel.dev", action: "monitor.apply.sync", resource: "manifest", resourceId: "sentinel.yaml", metadata: { created: 6 }, createdAt: now },
    ];
    this.logStream("Connected to SentinelOps v2.0 interactive engine", "info");
  }

  private logStream(text: string, kind: "ok" | "err" | "info"): void {
    this.eventStream.unshift({ id: uid("str"), text, kind, ts: new Date().toLocaleTimeString() });
    if (this.eventStream.length > 24) this.eventStream.pop();
  }

  private recordAudit(action: string, resource: string, resourceId: string | null, metadata: Record<string, unknown> = {}): void {
    this.auditLogs.unshift({
      id: uid("aud"),
      userId: "demo-user",
      actor: "elies@sentinel.dev",
      action,
      resource,
      resourceId,
      metadata,
      createdAt: new Date().toISOString(),
    });
  }

  private isInMaintenance(monitorId: string): boolean {
    const now = Date.now();
    return this.maintenances.some((w) => {
      const s = Date.parse(w.startsAt);
      const e = Date.parse(w.endsAt);
      return now >= s && now <= e && (w.monitorIds.length === 0 || w.monitorIds.includes(monitorId));
    });
  }

  tick(): void {
    for (const m of this.monitors) {
      if (!m.enabled) continue;
      const list = this.checks.get(m.id) ?? [];
      const last = list[list.length - 1];
      if (last && !last.ok) continue;
      const base = m.protocol === "tcp" ? 10 : m.protocol === "dns" ? 18 : 52;
      const latencyMs = Math.max(4, Math.round(base + (Math.random() - 0.35) * 28));
      list.push({
        id: uid("chk"),
        monitorId: m.id,
        protocol: m.protocol,
        region: m.region,
        ok: true,
        statusCode: m.protocol === "http" ? 200 : null,
        latencyMs,
        tlsDaysRemaining: m.protocol === "tls" ? 68 : null,
        assertionResults: [{ assertion: { type: "latency_lt", expected: 500 }, passed: true, actual: latencyMs, message: "Assertion passed" }],
        suppressedByMaintenance: this.isInMaintenance(m.id),
        error: null,
        checkedAt: new Date().toISOString(),
      });
      if (list.length > 40) list.shift();
      this.checks.set(m.id, list);
    }
  }

  getOverview(): DashboardOverview {
    const enriched: MonitorWithStats[] = this.monitors.map((m) => {
      const asc = this.checks.get(m.id) ?? [];
      const latestFirst = [...asc].reverse();
      const lats = latestFirst.map((c) => c.latencyMs);
      return {
        ...m,
        status: deriveMonitorStatus(m, latestFirst),
        uptimePct: calculateUptimePct(latestFirst),
        avgLatencyMs: lats.length > 0 ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : 0,
        p50LatencyMs: percentile(lats, 50),
        p95LatencyMs: percentile(lats, 95),
        p99LatencyMs: percentile(lats, 99),
        consecutiveFailures: computeConsecutiveFailures(latestFirst),
        slo: calculateSloSnapshot(latestFirst, m.sloTargetPct),
        lastCheck: latestFirst[0] ?? null,
        recentChecks: asc.slice(-30),
      };
    });

    const p95s = enriched.filter((m) => m.p95LatencyMs > 0).map((m) => m.p95LatencyMs);
    const p99s = enriched.filter((m) => m.p99LatencyMs > 0).map((m) => m.p99LatencyMs);
    const delivered = this.deliveries.filter((d) => d.status === "delivered").length;
    const dlq = this.deliveries.filter((d) => d.status === "dead_letter").length;

    return {
      globalUptimePct: enriched.length > 0 ? Math.round((enriched.reduce((s, m) => s + m.uptimePct, 0) / enriched.length) * 100) / 100 : 100,
      globalSloHealthy: enriched.filter((m) => m.slo.status === "healthy").length,
      totalMonitors: enriched.length,
      upCount: enriched.filter((m) => m.status === "up").length,
      degradedCount: enriched.filter((m) => m.status === "degraded").length,
      downCount: enriched.filter((m) => m.status === "down").length,
      pausedCount: enriched.filter((m) => m.status === "paused").length,
      maintenanceCount: enriched.filter((m) => m.status === "maintenance").length,
      avgP95LatencyMs: p95s.length > 0 ? Math.round(p95s.reduce((a, b) => a + b, 0) / p95s.length) : 0,
      avgP99LatencyMs: p99s.length > 0 ? Math.round(p99s.reduce((a, b) => a + b, 0) / p99s.length) : 0,
      openIncidents: this.incidents.filter((i) => i.status !== "resolved").length,
      mttrMs: calculateMttrMs(this.incidents),
      webhookDeliveryRatePct: this.deliveries.length > 0 ? Math.round((delivered / this.deliveries.length) * 1000) / 10 : 100,
      deadLetterCount: dlq,
      monitors: enriched,
      recentIncidents: this.incidents.slice(0, 12),
    };
  }

  getStream() { return this.eventStream; }
  listIncidents(status?: IncidentStatus) { return status ? this.incidents.filter((i) => i.status === status) : [...this.incidents]; }
  listIncidentEvents(id: string) { return [...(this.events.get(id) ?? [])]; }
  listWebhooks() { return [...this.webhooks]; }
  listDeliveries() { return [...this.deliveries]; }
  listMaintenances() { return [...this.maintenances]; }
  listEscalations() { return [...this.escalations]; }
  listApiKeys() { return [...this.apiKeys]; }
  listAuditLogs() { return [...this.auditLogs]; }

  addMonitor(input: CreateMonitorInput): void {
    const now = new Date().toISOString();
    const target = (input.target ?? input.url ?? "").trim();
    const protocol = input.protocol ?? "http";
    const m: Monitor = {
      id: uid("mon"),
      userId: "demo-user",
      name: input.name.trim(),
      protocol,
      url: target,
      target,
      method: input.method ?? "GET",
      headers: input.headers ?? {},
      intervalSec: input.intervalSec ?? 30,
      timeoutMs: input.timeoutMs ?? 5000,
      expectedStatus: input.expectedStatus ?? 200,
      expectedBody: input.expectedBody ?? null,
      assertions: input.assertions ?? [],
      failureThreshold: input.failureThreshold ?? 2,
      recoveryThreshold: input.recoveryThreshold ?? 1,
      sloTargetPct: input.sloTargetPct ?? 99.9,
      tags: input.tags ?? [],
      region: input.region ?? "eu-west-1",
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    this.monitors.unshift(m);
    this.checks.set(m.id, seededChecks(m.id, protocol, protocol === "tcp" ? 11 : 48, 10, [], protocol === "tls" ? 82 : null));
    this.recordAudit("monitor.created", "monitor", m.id, { name: m.name, protocol });
    this.logStream(`Created ${protocol.toUpperCase()} monitor '${m.name}'`, "info");
  }

  toggleMonitor(id: string): void {
    const m = this.monitors.find((x) => x.id === id);
    if (!m) return;
    m.enabled = !m.enabled;
    this.recordAudit(m.enabled ? "monitor.resumed" : "monitor.paused", "monitor", id);
    this.logStream(`${m.enabled ? "Resumed" : "Paused"} '${m.name}'`, "info");
  }

  deleteMonitor(id: string): void {
    const m = this.monitors.find((x) => x.id === id);
    if (!m) return;
    this.monitors = this.monitors.filter((x) => x.id !== id);
    this.checks.delete(id);
    this.recordAudit("monitor.deleted", "monitor", id, { name: m.name });
    this.logStream(`Deleted monitor '${m.name}'`, "info");
  }

  simulateProbe(id: string, forceFail: boolean): void {
    const m = this.monitors.find((x) => x.id === id);
    if (!m) return;
    const list = this.checks.get(id) ?? [];
    const suppressed = this.isInMaintenance(id);
    const err = forceFail ? (m.protocol === "http" ? "Expected HTTP 200, received 503" : "Connection timeout") : null;
    list.push({
      id: uid("chk"),
      monitorId: id,
      protocol: m.protocol,
      region: m.region,
      ok: !forceFail,
      statusCode: m.protocol === "http" ? (forceFail ? 503 : 200) : null,
      latencyMs: forceFail ? 1240 : 42,
      tlsDaysRemaining: m.protocol === "tls" ? (forceFail ? 3 : 68) : null,
      assertionResults: [],
      suppressedByMaintenance: suppressed,
      error: err,
      checkedAt: new Date().toISOString(),
    });
    this.checks.set(id, list);

    if (forceFail && !suppressed) {
      const existing = this.incidents.find((i) => i.monitorId === id && i.status !== "resolved");
      if (!existing) {
        const inc: Incident = {
          id: uid("inc"),
          monitorId: id,
          monitorName: m.name,
          userId: "demo-user",
          status: "open",
          severity: m.sloTargetPct >= 99.95 ? "sev1" : "sev2",
          title: `${m.name} is unreachable`,
          error: err ?? "Probe failed",
          assignedTo: null,
          escalationLevel: 0,
          rootCause: null,
          impactSummary: null,
          postmortemMd: null,
          startedAt: new Date().toISOString(),
          acknowledgedAt: null,
          resolvedAt: null,
        };
        this.incidents.unshift(inc);
        this.events.set(inc.id, [{ id: uid("evt"), incidentId: inc.id, kind: "opened", actor: "sentinel-prober", message: inc.error, createdAt: inc.startedAt }]);
        this.recordAudit("incident.opened", "incident", inc.id, { monitor: m.name });
        this.logStream(`INCIDENT OPENED: ${m.name} (${err})`, "err");
      }
    } else if (!forceFail) {
      const open = this.incidents.filter((i) => i.monitorId === id && i.status !== "resolved");
      for (const inc of open) {
        inc.status = "resolved";
        inc.resolvedAt = new Date().toISOString();
        this.addIncidentNote(inc.id, "Service recovered and passed probe assertions.", "sentinel-prober", "resolved");
      }
      this.logStream(`Probe OK: ${m.name} (42ms)`, "ok");
    } else {
      this.logStream(`Failure suppressed by maintenance window on ${m.name}`, "info");
    }
  }

  updateIncidentStatus(id: string, status: IncidentStatus): void {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) return;
    inc.status = status;
    const now = new Date().toISOString();
    if (status === "acknowledged") inc.acknowledgedAt = inc.acknowledgedAt ?? now;
    if (status === "resolved") inc.resolvedAt = now;
    this.addIncidentNote(id, `Status changed to ${status}.`, "elies@sentinel.dev", status === "acknowledged" ? "acknowledged" : status === "resolved" ? "resolved" : "opened");
    this.recordAudit(`incident.${status}`, "incident", id);
    this.logStream(`Incident '${inc.monitorName}' marked ${status}`, "info");
  }

  addIncidentNote(id: string, message: string, actor = "elies@sentinel.dev", kind: IncidentEvent["kind"] = "note"): void {
    const list = this.events.get(id) ?? [];
    list.push({ id: uid("evt"), incidentId: id, kind, actor, message, createdAt: new Date().toISOString() });
    this.events.set(id, list);
  }

  buildPostMortem(id: string): PostMortemReport | null {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) return null;
    const monitor = this.monitors.find((m) => m.id === inc.monitorId) ?? null;
    const report = generatePostMortem(inc, monitor, this.events.get(id) ?? [], this.checks.get(inc.monitorId) ?? []);
    inc.rootCause = report.rootCause;
    inc.impactSummary = report.impactSummary;
    inc.postmortemMd = report.markdown;
    this.addIncidentNote(id, "Post-mortem report generated.", "elies@sentinel.dev", "postmortem");
    this.recordAudit("incident.postmortem.generated", "incident", id);
    return report;
  }

  addWebhook(name: string, url: string, secretLen: number): void {
    const wh: WebhookTarget = {
      id: uid("wh"),
      userId: "demo-user",
      name,
      url,
      secretPreview: `whk***${secretLen}b`,
      eventTypes: ["incident.opened", "incident.resolved", "incident.escalated"],
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    this.webhooks.unshift(wh);
    this.recordAudit("webhook.created", "webhook", wh.id, { name });
    this.logStream(`Registered webhook '${name}'`, "info");
  }

  deleteWebhook(id: string): void {
    this.webhooks = this.webhooks.filter((w) => w.id !== id);
    this.recordAudit("webhook.deleted", "webhook", id);
  }

  simulateWebhookDelivery(webhookId: string, failToDlq: boolean): void {
    const wh = this.webhooks.find((w) => w.id === webhookId);
    if (!wh) return;
    const now = new Date().toISOString();
    this.deliveries.unshift({
      id: uid("del"),
      webhookId: wh.id,
      webhookName: wh.name,
      userId: "demo-user",
      event: failToDlq ? "incident.opened" : "webhook.test",
      status: failToDlq ? "dead_letter" : "delivered",
      attempts: failToDlq ? 5 : 1,
      maxAttempts: 5,
      nextRetryAt: null,
      lastStatusCode: failToDlq ? 503 : 200,
      lastError: failToDlq ? "HTTP 503 Service Unavailable (exhausted 5 retries)" : null,
      payload: JSON.stringify({ event: failToDlq ? "incident.opened" : "webhook.test", webhook: wh.name }),
      createdAt: now,
      updatedAt: now,
    });
    this.logStream(failToDlq ? `Webhook '${wh.name}' moved to DLQ after 5 retries` : `Webhook '${wh.name}' delivered (HTTP 200)`, failToDlq ? "err" : "ok");
  }

  replayDelivery(id: string): void {
    const d = this.deliveries.find((x) => x.id === id);
    if (!d) return;
    d.status = "delivered";
    d.attempts = 1;
    d.lastStatusCode = 200;
    d.lastError = null;
    d.updatedAt = new Date().toISOString();
    this.recordAudit("webhook.delivery.replayed", "webhook_delivery", id);
    this.logStream(`Replayed DLQ delivery ${id.slice(0, 8)} → HTTP 200`, "ok");
  }

  addMaintenance(name: string, monitorIds: string[], hours: number, reason: string): void {
    const now = Date.now();
    const win: MaintenanceWindow = {
      id: uid("mnt"),
      userId: "demo-user",
      name,
      monitorIds,
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + hours * 3600_000).toISOString(),
      reason,
      createdAt: new Date(now).toISOString(),
    };
    this.maintenances.unshift(win);
    this.recordAudit("maintenance.created", "maintenance", win.id, { name });
    this.logStream(`Started maintenance window '${name}' (${hours}h)`, "info");
  }

  deleteMaintenance(id: string): void {
    this.maintenances = this.maintenances.filter((w) => w.id !== id);
    this.recordAudit("maintenance.deleted", "maintenance", id);
  }

  createApiKey(name: string, scopes: ApiKeyScope[]): { record: ApiKeyRecord; preview: string } {
    const hex = Math.random().toString(16).slice(2, 10);
    const prefix = `sop_live_${hex}`;
    const preview = `${prefix}_${Math.random().toString(16).slice(2, 14)}`;
    const record: ApiKeyRecord = {
      id: uid("key"),
      userId: "demo-user",
      name,
      prefix,
      scopes,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.apiKeys.unshift(record);
    this.recordAudit("api_key.created", "api_key", record.id, { name, scopes });
    return { record, preview };
  }

  revokeApiKey(id: string): void {
    const key = this.apiKeys.find((k) => k.id === id);
    if (!key) return;
    key.revokedAt = new Date().toISOString();
    this.recordAudit("api_key.revoked", "api_key", id, { name: key.name });
  }

  getPublicStatusSnapshot(): PublicStatusSnapshot {
    const overview = this.getOverview();
    const components = overview.monitors.map((m) => ({
      id: m.id,
      name: m.name,
      protocol: m.protocol,
      status: m.status,
      uptimePct: m.uptimePct,
      p95LatencyMs: m.p95LatencyMs,
      dailyBuckets: buildDailyUptimeBuckets(this.checks.get(m.id) ?? [], 90),
    }));
    const overallStatus = overview.downCount > 0 ? "outage" : overview.degradedCount > 0 ? "degraded" : "operational";
    const now = Date.now();
    return {
      slug: "platform",
      title: "SentinelOps Platform Status",
      description: "Real-time availability and historical 90-day SLA transparency across all core infrastructure components.",
      overallStatus,
      updatedAt: new Date().toISOString(),
      components,
      activeMaintenances: this.maintenances
        .filter((w) => Date.parse(w.endsAt) > now)
        .map((w) => ({ name: w.name, reason: w.reason, startsAt: w.startsAt, endsAt: w.endsAt })),
      recentIncidents: this.incidents.slice(0, 5).map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        startedAt: i.startedAt,
        resolvedAt: i.resolvedAt,
      })),
    };
  }
}
