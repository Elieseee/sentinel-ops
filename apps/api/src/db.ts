import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  calculateMttrMs,
  calculateUptimePct,
  deriveMonitorStatus,
  percentile,
  type AuthUser,
  type CheckRecord,
  type CreateMonitorInput,
  type DashboardOverview,
  type Incident,
  type IncidentStatus,
  type Monitor,
  type MonitorWithStats,
  type WebhookTarget,
} from "@sentinel-ops/shared";
import { hashPassword } from "./auth.js";
import type { WebhookRecord } from "./webhooks.js";

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: string;
}

interface MonitorRow {
  id: string;
  user_id: string;
  name: string;
  url: string;
  method: "GET" | "HEAD";
  interval_sec: number;
  timeout_ms: number;
  expected_status: number;
  expected_body: string | null;
  enabled: number;
  created_at: string;
}

interface CheckRow {
  id: string;
  monitor_id: string;
  ok: number;
  status_code: number | null;
  latency_ms: number;
  error: string | null;
  checked_at: string;
}

interface IncidentRow {
  id: string;
  monitor_id: string;
  monitor_name: string;
  user_id: string;
  status: IncidentStatus;
  title: string;
  error: string;
  started_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

interface WebhookRow {
  id: string;
  user_id: string;
  name: string;
  url: string;
  secret: string;
  enabled: number;
  created_at: string;
}

function maskSecret(secret: string): string {
  if (secret.length <= 6) return "***";
  return `${secret.slice(0, 3)}***${secret.slice(-3)}`;
}

function mapMonitor(row: MonitorRow): Monitor {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    url: row.url,
    method: row.method,
    intervalSec: row.interval_sec,
    timeoutMs: row.timeout_ms,
    expectedStatus: row.expected_status,
    expectedBody: row.expected_body,
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
  };
}

function mapCheck(row: CheckRow): CheckRecord {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    ok: Boolean(row.ok),
    statusCode: row.status_code,
    latencyMs: row.latency_ms,
    error: row.error,
    checkedAt: row.checked_at,
  };
}

function mapIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    monitorName: row.monitor_name,
    userId: row.user_id,
    status: row.status,
    title: row.title,
    error: row.error,
    startedAt: row.started_at,
    acknowledgedAt: row.acknowledged_at,
    resolvedAt: row.resolved_at,
  };
}

export class SentinelDb {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS monitors (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'GET',
        interval_sec INTEGER NOT NULL DEFAULT 30,
        timeout_ms INTEGER NOT NULL DEFAULT 5000,
        expected_status INTEGER NOT NULL DEFAULT 200,
        expected_body TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS checks (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
        ok INTEGER NOT NULL,
        status_code INTEGER,
        latency_ms INTEGER NOT NULL,
        error TEXT,
        checked_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_checks_monitor_time ON checks(monitor_id, checked_at DESC);

      CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        error TEXT NOT NULL,
        started_at TEXT NOT NULL,
        acknowledged_at TEXT,
        resolved_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_incidents_user_status ON incidents(user_id, status);

      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        secret TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
    `);
  }

  createUser(email: string, name: string, passwordHash: string): AuthUser {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const normalized = email.trim().toLowerCase();
    this.db
      .prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, normalized, name.trim(), passwordHash, createdAt);
    return { id, email: normalized, name: name.trim(), createdAt };
  }

  findUserByEmail(email: string): (AuthUser & { passwordHash: string }) | null {
    const row = this.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email.trim().toLowerCase()) as unknown as UserRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at,
      passwordHash: row.password_hash,
    };
  }

  findUserById(id: string): AuthUser | null {
    const row = this.db
      .prepare("SELECT id, email, name, created_at FROM users WHERE id = ?")
      .get(id) as unknown as Omit<UserRow, "password_hash"> | undefined;
    if (!row) return null;
    return { id: row.id, email: row.email, name: row.name, createdAt: row.created_at };
  }

  createMonitor(userId: string, input: CreateMonitorInput): Monitor {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const method = input.method === "HEAD" ? "HEAD" : "GET";
    const intervalSec = Math.max(10, Math.min(3600, input.intervalSec ?? 30));
    const timeoutMs = Math.max(500, Math.min(30000, input.timeoutMs ?? 5000));
    const expectedStatus = Math.max(100, Math.min(599, input.expectedStatus ?? 200));

    this.db
      .prepare(
        `INSERT INTO monitors
         (id, user_id, name, url, method, interval_sec, timeout_ms, expected_status, expected_body, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        userId,
        input.name.trim(),
        input.url.trim(),
        method,
        intervalSec,
        timeoutMs,
        expectedStatus,
        input.expectedBody ?? null,
        createdAt,
      );
    return this.getMonitor(userId, id)!;
  }

  getMonitor(userId: string, monitorId: string): Monitor | null {
    const row = this.db
      .prepare("SELECT * FROM monitors WHERE id = ? AND user_id = ?")
      .get(monitorId, userId) as unknown as MonitorRow | undefined;
    return row ? mapMonitor(row) : null;
  }

  listAllEnabledMonitors(): Monitor[] {
    const rows = this.db
      .prepare("SELECT * FROM monitors WHERE enabled = 1")
      .all() as unknown as MonitorRow[];
    return rows.map(mapMonitor);
  }

  listMonitorsWithStats(userId: string): MonitorWithStats[] {
    const rows = this.db
      .prepare("SELECT * FROM monitors WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as MonitorRow[];

    return rows.map((row) => {
      const monitor = mapMonitor(row);
      const recentChecks = this.listChecks(monitor.id, 30);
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
        p95LatencyMs: percentile(latencies, 95),
        lastCheck: recentChecks[0] ?? null,
        recentChecks: [...recentChecks].reverse(),
      };
    });
  }

  updateMonitor(
    userId: string,
    monitorId: string,
    patch: Partial<CreateMonitorInput & { enabled: boolean }>,
  ): Monitor | null {
    const existing = this.getMonitor(userId, monitorId);
    if (!existing) return null;
    const next = {
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      url: patch.url !== undefined ? patch.url.trim() : existing.url,
      method: patch.method === "HEAD" ? "HEAD" : patch.method === "GET" ? "GET" : existing.method,
      intervalSec: patch.intervalSec ?? existing.intervalSec,
      timeoutMs: patch.timeoutMs ?? existing.timeoutMs,
      expectedStatus: patch.expectedStatus ?? existing.expectedStatus,
      expectedBody: patch.expectedBody !== undefined ? patch.expectedBody : existing.expectedBody,
      enabled: patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
    };
    this.db
      .prepare(
        `UPDATE monitors
         SET name = ?, url = ?, method = ?, interval_sec = ?, timeout_ms = ?,
             expected_status = ?, expected_body = ?, enabled = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        next.name,
        next.url,
        next.method,
        next.intervalSec,
        next.timeoutMs,
        next.expectedStatus,
        next.expectedBody,
        next.enabled,
        monitorId,
        userId,
      );
    return this.getMonitor(userId, monitorId);
  }

  deleteMonitor(userId: string, monitorId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM monitors WHERE id = ? AND user_id = ?")
      .run(monitorId, userId);
    return res.changes > 0;
  }

  recordCheck(
    monitorId: string,
    ok: boolean,
    statusCode: number | null,
    latencyMs: number,
    error: string | null,
  ): CheckRecord {
    const id = randomUUID();
    const checkedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO checks (id, monitor_id, ok, status_code, latency_ms, error, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, monitorId, ok ? 1 : 0, statusCode, Math.round(latencyMs), error, checkedAt);
    return { id, monitorId, ok, statusCode, latencyMs: Math.round(latencyMs), error, checkedAt };
  }

  listChecks(monitorId: string, limit = 30): CheckRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM checks WHERE monitor_id = ? ORDER BY checked_at DESC LIMIT ?")
      .all(monitorId, limit) as unknown as CheckRow[];
    return rows.map(mapCheck);
  }

  listIncidents(userId: string, status?: IncidentStatus): Incident[] {
    const baseSql = `
      SELECT i.*, m.name AS monitor_name
      FROM incidents i
      JOIN monitors m ON m.id = i.monitor_id
      WHERE i.user_id = ?
    `;
    const rows = (
      status
        ? this.db
            .prepare(`${baseSql} AND i.status = ? ORDER BY i.started_at DESC`)
            .all(userId, status)
        : this.db.prepare(`${baseSql} ORDER BY i.started_at DESC`).all(userId)
    ) as unknown as IncidentRow[];
    return rows.map(mapIncident);
  }

  openIncidentIfNeeded(monitor: Monitor, error: string): Incident | null {
    const existing = this.db
      .prepare(
        "SELECT id FROM incidents WHERE monitor_id = ? AND status IN ('open', 'acknowledged') LIMIT 1",
      )
      .get(monitor.id) as unknown as { id: string } | undefined;
    if (existing) return null;

    const id = randomUUID();
    const startedAt = new Date().toISOString();
    const title = `${monitor.name} is unreachable`;
    this.db
      .prepare(
        `INSERT INTO incidents (id, monitor_id, user_id, status, title, error, started_at)
         VALUES (?, ?, ?, 'open', ?, ?, ?)`,
      )
      .run(id, monitor.id, monitor.userId, title, error, startedAt);
    return this.getIncidentById(monitor.userId, id);
  }

  resolveOpenIncidents(monitorId: string, userId: string): Incident[] {
    const openRows = this.db
      .prepare(
        "SELECT id FROM incidents WHERE monitor_id = ? AND user_id = ? AND status IN ('open', 'acknowledged')",
      )
      .all(monitorId, userId) as unknown as Array<{ id: string }>;
    if (openRows.length === 0) return [];
    const resolvedAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ?",
    );
    const resolved: Incident[] = [];
    for (const row of openRows) {
      stmt.run(resolvedAt, row.id);
      const item = this.getIncidentById(userId, row.id);
      if (item) resolved.push(item);
    }
    return resolved;
  }

  getIncidentById(userId: string, incidentId: string): Incident | null {
    const row = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         WHERE i.id = ? AND i.user_id = ?`,
      )
      .get(incidentId, userId) as unknown as IncidentRow | undefined;
    return row ? mapIncident(row) : null;
  }

  updateIncidentStatus(userId: string, incidentId: string, status: IncidentStatus): Incident | null {
    const existing = this.getIncidentById(userId, incidentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const ackAt = status === "acknowledged" ? existing.acknowledgedAt ?? now : existing.acknowledgedAt;
    const resolvedAt = status === "resolved" ? now : null;
    this.db
      .prepare(
        "UPDATE incidents SET status = ?, acknowledged_at = ?, resolved_at = ? WHERE id = ? AND user_id = ?",
      )
      .run(status, ackAt, resolvedAt, incidentId, userId);
    return this.getIncidentById(userId, incidentId);
  }

  createWebhook(userId: string, name: string, url: string, secret: string): WebhookTarget {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO webhooks (id, user_id, name, url, secret, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
      )
      .run(id, userId, name.trim(), url.trim(), secret, createdAt);
    return {
      id,
      userId,
      name: name.trim(),
      url: url.trim(),
      secretPreview: maskSecret(secret),
      enabled: true,
      createdAt,
    };
  }

  listWebhooks(userId: string): WebhookTarget[] {
    const rows = this.db
      .prepare("SELECT * FROM webhooks WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as WebhookRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      url: r.url,
      secretPreview: maskSecret(r.secret),
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));
  }

  listWebhookRecords(userId: string): WebhookRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM webhooks WHERE user_id = ?")
      .all(userId) as unknown as WebhookRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      url: r.url,
      secret: r.secret,
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));
  }

  deleteWebhook(userId: string, webhookId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM webhooks WHERE id = ? AND user_id = ?")
      .run(webhookId, userId);
    return res.changes > 0;
  }

  getOverview(userId: string): DashboardOverview {
    const monitors = this.listMonitorsWithStats(userId);
    const incidents = this.listIncidents(userId);
    const upCount = monitors.filter((m) => m.status === "up").length;
    const degradedCount = monitors.filter((m) => m.status === "degraded").length;
    const downCount = monitors.filter((m) => m.status === "down").length;
    const pausedCount = monitors.filter((m) => m.status === "paused").length;
    const globalUptimePct =
      monitors.length > 0
        ? Math.round((monitors.reduce((sum, m) => sum + m.uptimePct, 0) / monitors.length) * 100) /
          100
        : 100;
    const p95s = monitors.filter((m) => m.p95LatencyMs > 0).map((m) => m.p95LatencyMs);
    const avgP95LatencyMs =
      p95s.length > 0 ? Math.round(p95s.reduce((a, b) => a + b, 0) / p95s.length) : 0;

    return {
      globalUptimePct,
      totalMonitors: monitors.length,
      upCount,
      degradedCount,
      downCount,
      pausedCount,
      avgP95LatencyMs,
      openIncidents: incidents.filter((i) => i.status !== "resolved").length,
      mttrMs: calculateMttrMs(incidents),
      monitors,
      recentIncidents: incidents.slice(0, 8),
    };
  }

  seedDemoData(): void {
    const existing = this.findUserByEmail("demo@sentinelops.dev");
    if (existing) return;
    const user = this.createUser("demo@sentinelops.dev", "SRE Demo", hashPassword("sentinel-demo"));
    const m1 = this.createMonitor(user.id, {
      name: "Edge API Gateway",
      url: "https://api.example.com/health",
      expectedStatus: 200,
    });
    const m2 = this.createMonitor(user.id, {
      name: "Auth Token Service",
      url: "https://auth.example.com/readyz",
      expectedStatus: 200,
    });
    for (let i = 0; i < 12; i++) {
      this.recordCheck(m1.id, true, 200, 42 + i * 3, null);
      this.recordCheck(m2.id, true, 200, 58 + i * 2, null);
    }
  }

  close(): void {
    this.db.close();
  }
}
