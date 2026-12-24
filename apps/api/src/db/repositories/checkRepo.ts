import { randomUUID } from "node:crypto";
import type { AssertionResult, CheckRecord, MonitorProtocol } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface CheckRow {
  id: string;
  monitor_id: string;
  protocol: MonitorProtocol;
  region: string;
  ok: number;
  status_code: number | null;
  latency_ms: number;
  tls_days_remaining: number | null;
  assertion_results_json: string;
  suppressed_by_maintenance: number;
  error: string | null;
  checked_at: string;
}

export interface RecordCheckInput {
  monitorId: string;
  protocol?: MonitorProtocol;
  region?: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  tlsDaysRemaining?: number | null;
  assertionResults?: AssertionResult[];
  suppressedByMaintenance?: boolean;
  error: string | null;
  checkedAt?: string;
}

function mapCheck(row: CheckRow): CheckRecord {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    protocol: row.protocol ?? "http",
    region: row.region ?? "eu-west-1",
    ok: Boolean(row.ok),
    statusCode: row.status_code,
    latencyMs: row.latency_ms,
    tlsDaysRemaining: row.tls_days_remaining ?? null,
    assertionResults: parseJson<AssertionResult[]>(row.assertion_results_json, []),
    suppressedByMaintenance: Boolean(row.suppressed_by_maintenance),
    error: row.error,
    checkedAt: row.checked_at,
  };
}

export class CheckRepo {
  constructor(private readonly db: DatabaseSync) {}

  record(input: RecordCheckInput): CheckRecord {
    const id = randomUUID();
    const checkedAt = input.checkedAt ?? new Date().toISOString();
    const protocol = input.protocol ?? "http";
    const region = input.region ?? "eu-west-1";
    const tlsDaysRemaining = input.tlsDaysRemaining ?? null;
    const assertionResults = input.assertionResults ?? [];
    const suppressed = Boolean(input.suppressedByMaintenance);
    const latencyMs = Math.round(input.latencyMs);

    this.db
      .prepare(
        `INSERT INTO checks
         (id, monitor_id, protocol, region, ok, status_code, latency_ms,
          tls_days_remaining, assertion_results_json, suppressed_by_maintenance, error, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.monitorId,
        protocol,
        region,
        input.ok ? 1 : 0,
        input.statusCode,
        latencyMs,
        tlsDaysRemaining,
        JSON.stringify(assertionResults),
        suppressed ? 1 : 0,
        input.error,
        checkedAt,
      );

    return {
      id,
      monitorId: input.monitorId,
      protocol,
      region,
      ok: input.ok,
      statusCode: input.statusCode,
      latencyMs,
      tlsDaysRemaining,
      assertionResults,
      suppressedByMaintenance: suppressed,
      error: input.error,
      checkedAt,
    };
  }

  listByMonitor(monitorId: string, limit = 30): CheckRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM checks WHERE monitor_id = ? ORDER BY checked_at DESC, rowid DESC LIMIT ?")
      .all(monitorId, limit) as unknown as CheckRow[];
    return rows.map(mapCheck);
  }

  listRecentForMonitors(monitorIds: readonly string[], perMonitorLimit = 60): Map<string, CheckRecord[]> {
    const map = new Map<string, CheckRecord[]>();
    if (monitorIds.length === 0) return map;
    for (const id of monitorIds) map.set(id, []);
    const placeholders = monitorIds.map(() => "?").join(", ");
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT *, ROW_NUMBER() OVER (PARTITION BY monitor_id ORDER BY checked_at DESC, rowid DESC) AS rn
           FROM checks
           WHERE monitor_id IN (${placeholders})
         ) WHERE rn <= ?
         ORDER BY monitor_id, checked_at DESC`,
      )
      .all(...monitorIds, perMonitorLimit) as unknown as CheckRow[];
    for (const row of rows) {
      const bucket = map.get(row.monitor_id);
      if (bucket) bucket.push(mapCheck(row));
    }
    return map;
  }

  listSince(monitorId: string, isoStart: string, limit = 5000): CheckRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM checks WHERE monitor_id = ? AND checked_at >= ? ORDER BY checked_at DESC, rowid DESC LIMIT ?",
      )
      .all(monitorId, isoStart, limit) as unknown as CheckRow[];
    return rows.map(mapCheck);
  }

  pruneOlderThan(isoCutoff: string): number {
    const res = this.db.prepare("DELETE FROM checks WHERE checked_at < ?").run(isoCutoff);
    return Number(res.changes);
  }
}
