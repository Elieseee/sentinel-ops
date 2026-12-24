import { randomUUID } from "node:crypto";
import type {
  CreateMonitorInput,
  Monitor,
  MonitorAssertion,
  MonitorProtocol,
  UpdateMonitorInput,
} from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface MonitorRow {
  id: string;
  user_id: string;
  name: string;
  protocol: MonitorProtocol;
  url: string;
  target: string;
  method: "GET" | "HEAD";
  headers_json: string;
  interval_sec: number;
  timeout_ms: number;
  expected_status: number;
  expected_body: string | null;
  assertions_json: string;
  failure_threshold: number;
  recovery_threshold: number;
  slo_target_pct: number;
  tags_json: string;
  region: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

function mapMonitor(row: MonitorRow): Monitor {
  const target = row.target || row.url;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    protocol: row.protocol ?? "http",
    url: row.url || target,
    target,
    method: row.method,
    headers: parseJson<Record<string, string>>(row.headers_json, {}),
    intervalSec: row.interval_sec,
    timeoutMs: row.timeout_ms,
    expectedStatus: row.expected_status,
    expectedBody: row.expected_body,
    assertions: parseJson<MonitorAssertion[]>(row.assertions_json, []),
    failureThreshold: row.failure_threshold ?? 1,
    recoveryThreshold: row.recovery_threshold ?? 1,
    sloTargetPct: row.slo_target_pct ?? 99.9,
    tags: parseJson<string[]>(row.tags_json, []),
    region: row.region ?? "eu-west-1",
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

export class MonitorRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(userId: string, input: CreateMonitorInput): Monitor {
    const id = randomUUID();
    const now = new Date().toISOString();
    const protocol: MonitorProtocol = input.protocol ?? "http";
    const target = (input.target ?? input.url ?? "").trim();
    const method = input.method === "HEAD" ? "HEAD" : "GET";
    const intervalSec = Math.max(10, Math.min(3600, input.intervalSec ?? 30));
    const timeoutMs = Math.max(500, Math.min(30000, input.timeoutMs ?? 5000));
    const expectedStatus = Math.max(100, Math.min(599, input.expectedStatus ?? 200));
    const failureThreshold = Math.max(1, Math.min(10, input.failureThreshold ?? 1));
    const recoveryThreshold = Math.max(1, Math.min(10, input.recoveryThreshold ?? 1));
    const sloTargetPct = Math.max(50, Math.min(99.99, input.sloTargetPct ?? 99.9));
    const region = input.region?.trim() || "eu-west-1";

    this.db
      .prepare(
        `INSERT INTO monitors
         (id, user_id, name, protocol, url, target, method, headers_json, interval_sec,
          timeout_ms, expected_status, expected_body, assertions_json, failure_threshold,
          recovery_threshold, slo_target_pct, tags_json, region, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.name.trim(),
        protocol,
        target,
        target,
        method,
        JSON.stringify(input.headers ?? {}),
        intervalSec,
        timeoutMs,
        expectedStatus,
        input.expectedBody ?? null,
        JSON.stringify(input.assertions ?? []),
        failureThreshold,
        recoveryThreshold,
        sloTargetPct,
        JSON.stringify(input.tags ?? []),
        region,
        now,
        now,
      );
    return this.get(userId, id)!;
  }

  get(userId: string, monitorId: string): Monitor | null {
    const row = this.db
      .prepare("SELECT * FROM monitors WHERE id = ? AND user_id = ?")
      .get(monitorId, userId) as unknown as MonitorRow | undefined;
    return row ? mapMonitor(row) : null;
  }

  findByName(userId: string, name: string): Monitor | null {
    const row = this.db
      .prepare("SELECT * FROM monitors WHERE user_id = ? AND name = ?")
      .get(userId, name.trim()) as unknown as MonitorRow | undefined;
    return row ? mapMonitor(row) : null;
  }

  listByUser(userId: string): Monitor[] {
    const rows = this.db
      .prepare("SELECT * FROM monitors WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as MonitorRow[];
    return rows.map(mapMonitor);
  }

  listAllEnabled(): Monitor[] {
    const rows = this.db
      .prepare("SELECT * FROM monitors WHERE enabled = 1")
      .all() as unknown as MonitorRow[];
    return rows.map(mapMonitor);
  }

  update(userId: string, monitorId: string, patch: UpdateMonitorInput): Monitor | null {
    const existing = this.get(userId, monitorId);
    if (!existing) return null;
    const nextTarget = (patch.target ?? patch.url ?? existing.target).trim();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE monitors
         SET name = ?, protocol = ?, url = ?, target = ?, method = ?, headers_json = ?,
             interval_sec = ?, timeout_ms = ?, expected_status = ?, expected_body = ?,
             assertions_json = ?, failure_threshold = ?, recovery_threshold = ?,
             slo_target_pct = ?, tags_json = ?, region = ?, enabled = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.protocol ?? existing.protocol,
        nextTarget,
        nextTarget,
        patch.method === "HEAD" ? "HEAD" : patch.method === "GET" ? "GET" : existing.method,
        JSON.stringify(patch.headers ?? existing.headers),
        patch.intervalSec ?? existing.intervalSec,
        patch.timeoutMs ?? existing.timeoutMs,
        patch.expectedStatus ?? existing.expectedStatus,
        patch.expectedBody !== undefined ? patch.expectedBody : existing.expectedBody,
        JSON.stringify(patch.assertions ?? existing.assertions),
        patch.failureThreshold ?? existing.failureThreshold,
        patch.recoveryThreshold ?? existing.recoveryThreshold,
        patch.sloTargetPct ?? existing.sloTargetPct,
        JSON.stringify(patch.tags ?? existing.tags),
        patch.region?.trim() || existing.region,
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        now,
        monitorId,
        userId,
      );
    return this.get(userId, monitorId);
  }

  delete(userId: string, monitorId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM monitors WHERE id = ? AND user_id = ?")
      .run(monitorId, userId);
    return res.changes > 0;
  }
}
