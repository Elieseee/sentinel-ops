import { randomUUID } from "node:crypto";
import type { WebhookDelivery, WebhookDeliveryStatus, WebhookTarget } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

export interface WebhookRecord {
  id: string;
  userId: string;
  name: string;
  url: string;
  secret: string;
  eventTypes: string[];
  enabled: boolean;
  createdAt: string;
}

interface WebhookRow {
  id: string;
  user_id: string;
  name: string;
  url: string;
  secret: string;
  event_types_json: string;
  enabled: number;
  created_at: string;
}

interface DeliveryRow {
  id: string;
  webhook_id: string;
  webhook_name: string;
  user_id: string;
  event: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
  last_status_code: number | null;
  last_error: string | null;
  payload: string;
  created_at: string;
  updated_at: string;
}

function maskPreview(value: string): string {
  if (value.length <= 6) return "***";
  return `${value.slice(0, 3)}***${value.slice(-3)}`;
}

function mapDelivery(row: DeliveryRow): WebhookDelivery {
  return {
    id: row.id,
    webhookId: row.webhook_id,
    webhookName: row.webhook_name,
    userId: row.user_id,
    event: row.event,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    nextRetryAt: row.next_retry_at,
    lastStatusCode: row.last_status_code,
    lastError: row.last_error,
    payload: row.payload,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class WebhookRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(
    userId: string,
    name: string,
    url: string,
    signingKey: string,
    eventTypes: string[] = ["incident.opened", "incident.resolved", "incident.escalated"],
  ): WebhookTarget {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO webhooks (id, user_id, name, url, secret, event_types_json, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(id, userId, name.trim(), url.trim(), signingKey, JSON.stringify(eventTypes), createdAt);
    return {
      id,
      userId,
      name: name.trim(),
      url: url.trim(),
      secretPreview: maskPreview(signingKey),
      eventTypes,
      enabled: true,
      createdAt,
    };
  }

  list(userId: string): WebhookTarget[] {
    const rows = this.db
      .prepare("SELECT * FROM webhooks WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as WebhookRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      url: r.url,
      secretPreview: maskPreview(r.secret),
      eventTypes: parseJson<string[]>(r.event_types_json, ["incident.opened", "incident.resolved"]),
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));
  }

  listRecords(userId: string): WebhookRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM webhooks WHERE user_id = ?")
      .all(userId) as unknown as WebhookRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      url: r.url,
      secret: r.secret,
      eventTypes: parseJson<string[]>(r.event_types_json, ["incident.opened", "incident.resolved"]),
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
    }));
  }

  getRecord(userId: string, webhookId: string): WebhookRecord | null {
    const row = this.db
      .prepare("SELECT * FROM webhooks WHERE id = ? AND user_id = ?")
      .get(webhookId, userId) as unknown as WebhookRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      url: row.url,
      secret: row.secret,
      eventTypes: parseJson<string[]>(row.event_types_json, ["incident.opened", "incident.resolved"]),
      enabled: Boolean(row.enabled),
      createdAt: row.created_at,
    };
  }

  delete(userId: string, webhookId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM webhooks WHERE id = ? AND user_id = ?")
      .run(webhookId, userId);
    return res.changes > 0;
  }

  enqueueDelivery(
    webhook: WebhookRecord,
    event: string,
    payload: string,
    maxAttempts = 5,
  ): WebhookDelivery {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO webhook_deliveries
         (id, webhook_id, user_id, event, status, attempts, max_attempts, next_retry_at, payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?)`,
      )
      .run(id, webhook.id, webhook.userId, event, maxAttempts, now, payload, now, now);
    return this.getDelivery(webhook.userId, id)!;
  }

  getDelivery(userId: string, deliveryId: string): WebhookDelivery | null {
    const row = this.db
      .prepare(
        `SELECT d.*, w.name AS webhook_name
         FROM webhook_deliveries d
         JOIN webhooks w ON w.id = d.webhook_id
         WHERE d.id = ? AND d.user_id = ?`,
      )
      .get(deliveryId, userId) as unknown as DeliveryRow | undefined;
    return row ? mapDelivery(row) : null;
  }

  listDeliveries(userId: string, status?: WebhookDeliveryStatus, limit = 50): WebhookDelivery[] {
    const rows = (
      status
        ? this.db
            .prepare(
              `SELECT d.*, w.name AS webhook_name
               FROM webhook_deliveries d
               JOIN webhooks w ON w.id = d.webhook_id
               WHERE d.user_id = ? AND d.status = ?
               ORDER BY d.created_at DESC LIMIT ?`,
            )
            .all(userId, status, limit)
        : this.db
            .prepare(
              `SELECT d.*, w.name AS webhook_name
               FROM webhook_deliveries d
               JOIN webhooks w ON w.id = d.webhook_id
               WHERE d.user_id = ?
               ORDER BY d.created_at DESC LIMIT ?`,
            )
            .all(userId, limit)
    ) as unknown as DeliveryRow[];
    return rows.map(mapDelivery);
  }

  listDueDeliveries(nowIso = new Date().toISOString(), limit = 25): Array<WebhookDelivery & { url: string; secret: string }> {
    const rows = this.db
      .prepare(
        `SELECT d.*, w.name AS webhook_name, w.url AS webhook_url, w.secret AS webhook_secret
         FROM webhook_deliveries d
         JOIN webhooks w ON w.id = d.webhook_id
         WHERE d.status IN ('pending', 'retrying') AND (d.next_retry_at IS NULL OR d.next_retry_at <= ?)
         ORDER BY d.created_at ASC LIMIT ?`,
      )
      .all(nowIso, limit) as unknown as Array<DeliveryRow & { webhook_url: string; webhook_secret: string }>;
    return rows.map((row) => ({
      ...mapDelivery(row),
      url: row.webhook_url,
      secret: row.webhook_secret,
    }));
  }

  markDelivered(deliveryId: string, attempts: number, statusCode: number): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE webhook_deliveries
         SET status = 'delivered', attempts = ?, last_status_code = ?, last_error = NULL,
             next_retry_at = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(attempts, statusCode, now, deliveryId);
  }

  markRetryOrDeadLetter(
    deliveryId: string,
    attempts: number,
    maxAttempts: number,
    statusCode: number | null,
    error: string,
    nextRetryAt: string | null,
  ): WebhookDeliveryStatus {
    const status: WebhookDeliveryStatus = attempts >= maxAttempts ? "dead_letter" : "retrying";
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE webhook_deliveries
         SET status = ?, attempts = ?, last_status_code = ?, last_error = ?,
             next_retry_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(status, attempts, statusCode, error, status === "retrying" ? nextRetryAt : null, now, deliveryId);
    return status;
  }

  replayDelivery(userId: string, deliveryId: string): WebhookDelivery | null {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE webhook_deliveries
         SET status = 'pending', attempts = 0, last_error = NULL, next_retry_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(now, now, deliveryId, userId);
    if (res.changes === 0) return null;
    return this.getDelivery(userId, deliveryId);
  }
}
