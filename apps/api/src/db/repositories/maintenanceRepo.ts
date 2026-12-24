import { randomUUID } from "node:crypto";
import type { MaintenanceWindow } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface MaintenanceRow {
  id: string;
  user_id: string;
  name: string;
  monitor_ids_json: string;
  starts_at: string;
  ends_at: string;
  reason: string;
  created_at: string;
}

function mapRow(row: MaintenanceRow): MaintenanceWindow {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    monitorIds: parseJson<string[]>(row.monitor_ids_json, []),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

export class MaintenanceRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(
    userId: string,
    input: { name: string; monitorIds: string[]; startsAt: string; endsAt: string; reason: string },
  ): MaintenanceWindow {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO maintenance_windows (id, user_id, name, monitor_ids_json, starts_at, ends_at, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.name.trim(),
        JSON.stringify(input.monitorIds),
        input.startsAt,
        input.endsAt,
        input.reason.trim(),
        createdAt,
      );
    return {
      id,
      userId,
      name: input.name.trim(),
      monitorIds: [...input.monitorIds],
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reason: input.reason.trim(),
      createdAt,
    };
  }

  list(userId: string): MaintenanceWindow[] {
    const rows = this.db
      .prepare("SELECT * FROM maintenance_windows WHERE user_id = ? ORDER BY starts_at DESC")
      .all(userId) as unknown as MaintenanceRow[];
    return rows.map(mapRow);
  }

  listActive(userId: string, nowIso = new Date().toISOString()): MaintenanceWindow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM maintenance_windows WHERE user_id = ? AND starts_at <= ? AND ends_at >= ?",
      )
      .all(userId, nowIso, nowIso) as unknown as MaintenanceRow[];
    return rows.map(mapRow);
  }

  isMonitorInMaintenance(userId: string, monitorId: string, nowIso = new Date().toISOString()): boolean {
    const active = this.listActive(userId, nowIso);
    return active.some((w) => w.monitorIds.length === 0 || w.monitorIds.includes(monitorId));
  }

  delete(userId: string, windowId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM maintenance_windows WHERE id = ? AND user_id = ?")
      .run(windowId, userId);
    return res.changes > 0;
  }
}
