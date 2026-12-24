import { randomUUID } from "node:crypto";
import type {
  Incident,
  IncidentEvent,
  IncidentSeverity,
  IncidentStatus,
  Monitor,
} from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";

interface IncidentRow {
  id: string;
  monitor_id: string;
  monitor_name: string;
  user_id: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  title: string;
  error: string;
  assigned_to: string | null;
  escalation_level: number;
  root_cause: string | null;
  impact_summary: string | null;
  postmortem_md: string | null;
  started_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

interface IncidentEventRow {
  id: string;
  incident_id: string;
  kind: IncidentEvent["kind"];
  actor: string;
  message: string;
  created_at: string;
}

function mapIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    monitorName: row.monitor_name,
    userId: row.user_id,
    status: row.status,
    severity: row.severity ?? "sev2",
    title: row.title,
    error: row.error,
    assignedTo: row.assigned_to ?? null,
    escalationLevel: row.escalation_level ?? 0,
    rootCause: row.root_cause ?? null,
    impactSummary: row.impact_summary ?? null,
    postmortemMd: row.postmortem_md ?? null,
    startedAt: row.started_at,
    acknowledgedAt: row.acknowledged_at,
    resolvedAt: row.resolved_at,
  };
}

function mapEvent(row: IncidentEventRow): IncidentEvent {
  return {
    id: row.id,
    incidentId: row.incident_id,
    kind: row.kind,
    actor: row.actor,
    message: row.message,
    createdAt: row.created_at,
  };
}

function deriveSeverity(monitor: Monitor): IncidentSeverity {
  if (monitor.sloTargetPct >= 99.95 || monitor.tags.includes("critical")) return "sev1";
  if (monitor.sloTargetPct >= 99.5) return "sev2";
  return "sev3";
}

export class IncidentRepo {
  constructor(private readonly db: DatabaseSync) {}

  list(userId: string, status?: IncidentStatus, severity?: IncidentSeverity): Incident[] {
    const clauses = ["i.user_id = ?"];
    const params: (string | number)[] = [userId];
    if (status) {
      clauses.push("i.status = ?");
      params.push(status);
    }
    if (severity) {
      clauses.push("i.severity = ?");
      params.push(severity);
    }
    const sql = `
      SELECT i.*, m.name AS monitor_name
      FROM incidents i
      JOIN monitors m ON m.id = i.monitor_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY i.started_at DESC
    `;
    const rows = this.db.prepare(sql).all(...params) as unknown as IncidentRow[];
    return rows.map(mapIncident);
  }

  listAllUnacknowledged(): Incident[] {
    const rows = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         WHERE i.status = 'open'
         ORDER BY i.started_at ASC`,
      )
      .all() as unknown as IncidentRow[];
    return rows.map(mapIncident);
  }

  getById(userId: string, incidentId: string): Incident | null {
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

  openIfNeeded(monitor: Monitor, error: string): Incident | null {
    const existing = this.db
      .prepare(
        "SELECT id FROM incidents WHERE monitor_id = ? AND status IN ('open', 'acknowledged') LIMIT 1",
      )
      .get(monitor.id) as unknown as { id: string } | undefined;
    if (existing) return null;

    const id = randomUUID();
    const startedAt = new Date().toISOString();
    const severity = deriveSeverity(monitor);
    const title = `${monitor.name} is unreachable`;
    this.db
      .prepare(
        `INSERT INTO incidents (id, monitor_id, user_id, status, severity, title, error, started_at)
         VALUES (?, ?, ?, 'open', ?, ?, ?, ?)`,
      )
      .run(id, monitor.id, monitor.userId, severity, title, error, startedAt);
    this.addEvent(id, "opened", "sentinel-prober", error);
    return this.getById(monitor.userId, id);
  }

  resolveForMonitor(monitorId: string, userId: string): Incident[] {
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
      this.addEvent(row.id, "resolved", "sentinel-prober", "Service recovered.");
      const item = this.getById(userId, row.id);
      if (item) resolved.push(item);
    }
    return resolved;
  }

  updateStatus(
    userId: string,
    incidentId: string,
    status: IncidentStatus,
    actor = "operator",
    assignedTo?: string | null,
  ): Incident | null {
    const existing = this.getById(userId, incidentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const ackAt = status === "acknowledged" ? existing.acknowledgedAt ?? now : existing.acknowledgedAt;
    const resolvedAt = status === "resolved" ? now : null;
    const nextAssignee = assignedTo !== undefined ? assignedTo : existing.assignedTo;
    this.db
      .prepare(
        `UPDATE incidents
         SET status = ?, acknowledged_at = ?, resolved_at = ?, assigned_to = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(status, ackAt, resolvedAt, nextAssignee, incidentId, userId);

    const kind = status === "acknowledged" ? "acknowledged" : status === "resolved" ? "resolved" : "opened";
    this.addEvent(incidentId, kind, actor, `Status changed to ${status}.`);
    return this.getById(userId, incidentId);
  }

  advanceEscalation(incidentId: string, level: number, target: string): void {
    this.db
      .prepare("UPDATE incidents SET escalation_level = ? WHERE id = ?")
      .run(level, incidentId);
    this.addEvent(incidentId, "escalated", "escalation-worker", `Escalated to level ${level} (${target}).`);
  }

  savePostMortem(
    userId: string,
    incidentId: string,
    rootCause: string,
    impactSummary: string,
    markdown: string,
    actor: string,
  ): Incident | null {
    const res = this.db
      .prepare(
        `UPDATE incidents
         SET root_cause = ?, impact_summary = ?, postmortem_md = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(rootCause, impactSummary, markdown, incidentId, userId);
    if (res.changes === 0) return null;
    this.addEvent(incidentId, "postmortem", actor, "Post-mortem report generated.");
    return this.getById(userId, incidentId);
  }

  addEvent(
    incidentId: string,
    kind: IncidentEvent["kind"],
    actor: string,
    message: string,
  ): IncidentEvent {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO incident_events (id, incident_id, kind, actor, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, incidentId, kind, actor, message.trim(), createdAt);
    return { id, incidentId, kind, actor, message: message.trim(), createdAt };
  }

  listEvents(incidentId: string): IncidentEvent[] {
    const rows = this.db
      .prepare("SELECT * FROM incident_events WHERE incident_id = ? ORDER BY created_at ASC")
      .all(incidentId) as unknown as IncidentEventRow[];
    return rows.map(mapEvent);
  }
}
