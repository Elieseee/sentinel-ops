import { randomUUID } from "node:crypto";
import type { AuditLogEntry } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface AuditRow {
  id: string;
  user_id: string;
  actor: string;
  action: string;
  resource: string;
  resource_id: string | null;
  metadata_json: string;
  created_at: string;
}

export class AuditRepo {
  constructor(private readonly db: DatabaseSync) {}

  record(
    userId: string,
    actor: string,
    action: string,
    resource: string,
    resourceId: string | null = null,
    metadata: Record<string, unknown> = {},
  ): AuditLogEntry {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, user_id, actor, action, resource, resource_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, actor, action, resource, resourceId, JSON.stringify(metadata), createdAt);
    return { id, userId, actor, action, resource, resourceId, metadata, createdAt };
  }

  list(
    userId: string,
    filters: { action?: string; resource?: string; limit?: number } = {},
  ): AuditLogEntry[] {
    const clauses = ["user_id = ?"];
    const params: (string | number)[] = [userId];
    if (filters.action) {
      clauses.push("action = ?");
      params.push(filters.action);
    }
    if (filters.resource) {
      clauses.push("resource = ?");
      params.push(filters.resource);
    }
    const limit = Math.max(1, Math.min(200, filters.limit ?? 50));
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT * FROM audit_logs WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
      )
      .all(...params) as unknown as AuditRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      actor: r.actor,
      action: r.action,
      resource: r.resource,
      resourceId: r.resource_id,
      metadata: parseJson<Record<string, unknown>>(r.metadata_json, {}),
      createdAt: r.created_at,
    }));
  }
}
