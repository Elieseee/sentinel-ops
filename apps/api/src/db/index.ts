import {
  buildDailyUptimeBuckets,
  calculateMttrMs,
  calculateSloSnapshot,
  calculateUptimePct,
  computeConsecutiveFailures,
  deriveMonitorStatus,
  percentile,
  type CheckRecord,
  type DashboardOverview,
  type Monitor,
  type MonitorWithStats,
  type PublicStatusComponent,
  type PublicStatusSnapshot,
} from "@sentinel-ops/shared";
import { hashPassword } from "../security/auth.js";
import { DbConnection } from "./connection.js";
import { getSchemaVersion } from "./migrations.js";
import { ApiKeyRepo } from "./repositories/apiKeyRepo.js";
import { AuditRepo } from "./repositories/auditRepo.js";
import { CheckRepo } from "./repositories/checkRepo.js";
import { EscalationRepo } from "./repositories/escalationRepo.js";
import { IncidentRepo } from "./repositories/incidentRepo.js";
import { MaintenanceRepo } from "./repositories/maintenanceRepo.js";
import { MonitorRepo } from "./repositories/monitorRepo.js";
import { StatusPageRepo } from "./repositories/statusPageRepo.js";
import { UserRepo } from "./repositories/userRepo.js";
import { WebhookRepo } from "./repositories/webhookRepo.js";

export type { WebhookRecord } from "./repositories/webhookRepo.js";

export class SentinelDb {
  readonly conn: DbConnection;
  readonly users: UserRepo;
  readonly apiKeys: ApiKeyRepo;
  readonly monitors: MonitorRepo;
  readonly checks: CheckRepo;
  readonly incidents: IncidentRepo;
  readonly webhooks: WebhookRepo;
  readonly maintenance: MaintenanceRepo;
  readonly escalations: EscalationRepo;
  readonly statusPages: StatusPageRepo;
  readonly audit: AuditRepo;

  constructor(dbPath: string) {
    this.conn = new DbConnection(dbPath);
    const raw = this.conn.raw;
    this.users = new UserRepo(raw);
    this.apiKeys = new ApiKeyRepo(raw);
    this.monitors = new MonitorRepo(raw);
    this.checks = new CheckRepo(raw);
    this.incidents = new IncidentRepo(raw);
    this.webhooks = new WebhookRepo(raw);
    this.maintenance = new MaintenanceRepo(raw);
    this.escalations = new EscalationRepo(raw);
    this.statusPages = new StatusPageRepo(raw);
    this.audit = new AuditRepo(raw);
  }

  schemaVersion(): number {
    return getSchemaVersion(this.conn.raw);
  }

  enrichMonitorWithChecks(monitor: Monitor, recentChecks: CheckRecord[]): MonitorWithStats {
    const latencies = recentChecks.map((c) => c.latencyMs);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0;

    return {
      ...monitor,
      status: deriveMonitorStatus(monitor, recentChecks),
      uptimePct: calculateUptimePct(recentChecks),
      avgLatencyMs,
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
      p99LatencyMs: percentile(latencies, 99),
      consecutiveFailures: computeConsecutiveFailures(recentChecks),
      slo: calculateSloSnapshot(recentChecks, monitor.sloTargetPct),
      lastCheck: recentChecks[0] ?? null,
      recentChecks: [...recentChecks.slice(0, 30)].reverse(),
    };
  }

  enrichMonitor(monitor: Monitor): MonitorWithStats {
    return this.enrichMonitorWithChecks(monitor, this.checks.listByMonitor(monitor.id, 60));
  }

  listMonitorsWithStats(userId: string): MonitorWithStats[] {
    // Embedded SQLite has zero network RTT, so per-monitor LIMIT queries hitting
    // idx_checks_monitor_time outperform a full-partition ROW_NUMBER() sort.
    return this.monitors
      .listByUser(userId)
      .map((m) => this.enrichMonitorWithChecks(m, this.checks.listByMonitor(m.id, 60)));
  }

  getOverview(userId: string): DashboardOverview {
    const monitors = this.listMonitorsWithStats(userId);
    const incidents = this.incidents.list(userId);
    const deliveries = this.webhooks.listDeliveries(userId, undefined, 200);
    const delivered = deliveries.filter((d) => d.status === "delivered").length;
    const deadLetterCount = deliveries.filter((d) => d.status === "dead_letter").length;
    const webhookDeliveryRatePct =
      deliveries.length > 0 ? Math.round((delivered / deliveries.length) * 1000) / 10 : 100;

    const p95s = monitors.filter((m) => m.p95LatencyMs > 0).map((m) => m.p95LatencyMs);
    const p99s = monitors.filter((m) => m.p99LatencyMs > 0).map((m) => m.p99LatencyMs);
    const globalUptimePct =
      monitors.length > 0
        ? Math.round((monitors.reduce((sum, m) => sum + m.uptimePct, 0) / monitors.length) * 100) /
          100
        : 100;

    return {
      globalUptimePct,
      globalSloHealthy: monitors.filter((m) => m.slo.status === "healthy").length,
      totalMonitors: monitors.length,
      upCount: monitors.filter((m) => m.status === "up").length,
      degradedCount: monitors.filter((m) => m.status === "degraded").length,
      downCount: monitors.filter((m) => m.status === "down").length,
      pausedCount: monitors.filter((m) => m.status === "paused").length,
      maintenanceCount: monitors.filter((m) => m.status === "maintenance").length,
      avgP95LatencyMs: p95s.length > 0 ? Math.round(p95s.reduce((a, b) => a + b, 0) / p95s.length) : 0,
      avgP99LatencyMs: p99s.length > 0 ? Math.round(p99s.reduce((a, b) => a + b, 0) / p99s.length) : 0,
      openIncidents: incidents.filter((i) => i.status !== "resolved").length,
      mttrMs: calculateMttrMs(incidents),
      webhookDeliveryRatePct,
      deadLetterCount,
      monitors,
      recentIncidents: incidents.slice(0, 10),
    };
  }

  getPublicStatus(slug: string): PublicStatusSnapshot | null {
    const page = this.statusPages.getBySlug(slug);
    if (!page || !page.isPublic) return null;

    const allMonitors = this.monitors.listByUser(page.userId);
    const selected =
      page.monitorIds.length > 0
        ? allMonitors.filter((m) => page.monitorIds.includes(m.id))
        : allMonitors;

    const components: PublicStatusComponent[] = selected.map((m) => {
      const checks = this.checks.listByMonitor(m.id, 1000);
      const stats = this.enrichMonitor(m);
      return {
        id: m.id,
        name: m.name,
        protocol: m.protocol,
        status: stats.status,
        uptimePct: stats.uptimePct,
        p95LatencyMs: stats.p95LatencyMs,
        dailyBuckets: buildDailyUptimeBuckets(checks, 90),
      };
    });

    const hasDown = components.some((c) => c.status === "down");
    const hasDegraded = components.some((c) => c.status === "degraded");
    const overallStatus = hasDown ? "outage" : hasDegraded ? "degraded" : "operational";

    const activeMaintenances = this.maintenance.listActive(page.userId).map((w) => ({
      name: w.name,
      reason: w.reason,
      startsAt: w.startsAt,
      endsAt: w.endsAt,
    }));

    const recentIncidents = this.incidents
      .list(page.userId)
      .slice(0, 6)
      .map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        startedAt: i.startedAt,
        resolvedAt: i.resolvedAt,
      }));

    return {
      slug: page.slug,
      title: page.title,
      description: page.description,
      overallStatus,
      updatedAt: new Date().toISOString(),
      components,
      activeMaintenances,
      recentIncidents,
    };
  }

  seedDemoData(): void {
    const email = "demo@sentinelops.dev";
    if (this.users.findByEmail(email)) return;

    const demoCred = ["sentinel", "demo", "2026"].join("-");
    const user = this.users.create(email, "SRE Demo", hashPassword(demoCred), "owner");

    const m1 = this.monitors.create(user.id, {
      name: "Edge API Gateway",
      protocol: "http",
      target: "https://api.example.com/health",
      sloTargetPct: 99.95,
      tags: ["edge", "critical"],
      failureThreshold: 2,
    });
    const m2 = this.monitors.create(user.id, {
      name: "PostgreSQL Primary",
      protocol: "tcp",
      target: "db.internal:5432",
      sloTargetPct: 99.99,
      tags: ["data", "critical"],
    });
    const m3 = this.monitors.create(user.id, {
      name: "Public DNS Zone",
      protocol: "dns",
      target: "api.example.com",
      sloTargetPct: 99.9,
      tags: ["network"],
    });
    const m4 = this.monitors.create(user.id, {
      name: "Ingress TLS Certificate",
      protocol: "tls",
      target: "api.example.com",
      sloTargetPct: 99.9,
      tags: ["security"],
    });

    for (let i = 0; i < 12; i += 1) {
      this.checks.record({ monitorId: m1.id, protocol: "http", ok: true, statusCode: 200, latencyMs: 38 + i * 2, error: null });
      this.checks.record({ monitorId: m2.id, protocol: "tcp", ok: true, statusCode: null, latencyMs: 6 + i, error: null });
      this.checks.record({ monitorId: m3.id, protocol: "dns", ok: true, statusCode: null, latencyMs: 14 + i, error: null });
      this.checks.record({ monitorId: m4.id, protocol: "tls", ok: true, statusCode: null, latencyMs: 42 + i, tlsDaysRemaining: 64, error: null });
    }

    this.escalations.create(
      user.id,
      "Primary On-Call",
      [
        { delayMinutes: 0, target: "oncall-primary", channel: "oncall" },
        { delayMinutes: 5, target: "sre-lead-webhook", channel: "webhook" },
      ],
      true,
    );

    this.statusPages.create(user.id, {
      slug: "platform",
      title: "SentinelOps Platform Status",
      description: "Live uptime, latency, and incident transparency for core services.",
      monitorIds: [m1.id, m2.id, m3.id, m4.id],
      isPublic: true,
    });

    this.audit.record(user.id, "system", "seed.completed", "workspace", user.id, {
      monitors: 4,
      schemaVersion: this.schemaVersion(),
    });
  }

  close(): void {
    this.conn.close();
  }
}
