import type { WebhookDelivery } from "@sentinel-ops/shared";
import type { SentinelDb, WebhookRecord } from "../db/index.js";
import type { MetricsRegistry } from "../observability/metrics.js";
import { signWebhookPayload } from "./webhookSigner.js";

export function enqueueWebhookEvent(
  db: SentinelDb,
  userId: string,
  event: string,
  data: unknown,
  maxAttempts = 5,
): WebhookDelivery[] {
  const targets = db.webhooks
    .listRecords(userId)
    .filter((t) => t.enabled && (t.eventTypes.includes(event) || t.eventTypes.includes("*")));
  if (targets.length === 0) return [];
  const timestamp = new Date().toISOString();
  const payload = JSON.stringify({ event, timestamp, data });
  return targets.map((t) => db.webhooks.enqueueDelivery(t, event, payload, maxAttempts));
}

export async function dispatchWebhooks(
  targets: readonly WebhookRecord[],
  event: string,
  data: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const active = targets.filter((t) => t.enabled);
  if (active.length === 0) return;
  const timestamp = new Date().toISOString();
  const payload = JSON.stringify({ event, timestamp, data });

  await Promise.allSettled(
    active.map(async (target) => {
      const sig = signWebhookPayload(payload, target.secret, timestamp);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        await fetchImpl(target.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Sentinel-Event": event,
            "X-Sentinel-Timestamp": timestamp,
            "X-Sentinel-Signature-256": `sha256=${sig}`,
          },
          body: payload,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}

export interface WebhookWorkerOptions {
  fetchImpl?: typeof fetch;
  baseDelayMs?: number;
  metrics?: MetricsRegistry;
  intervalMs?: number;
}

export class WebhookWorker {
  private readonly fetchImpl: typeof fetch;
  private readonly baseDelayMs: number;
  private readonly metrics?: MetricsRegistry;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: SentinelDb,
    options: WebhookWorkerOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseDelayMs = options.baseDelayMs ?? 1000;
    this.metrics = options.metrics;
  }

  start(intervalMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processDue();
    }, intervalMs);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async processDue(nowMs = Date.now()): Promise<{ delivered: number; retried: number; deadLettered: number }> {
    if (this.running) return { delivered: 0, retried: 0, deadLettered: 0 };
    this.running = true;
    const summary = { delivered: 0, retried: 0, deadLettered: 0 };

    try {
      const due = this.db.webhooks.listDueDeliveries(new Date(nowMs).toISOString(), 25);
      for (const item of due) {
        const nextAttempt = item.attempts + 1;
        const timestamp = new Date(nowMs).toISOString();
        const sig = signWebhookPayload(item.payload, item.secret, timestamp);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);

        try {
          const res = await this.fetchImpl(item.url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Sentinel-Event": item.event,
              "X-Sentinel-Delivery-Id": item.id,
              "X-Sentinel-Attempt": String(nextAttempt),
              "X-Sentinel-Timestamp": timestamp,
              "X-Sentinel-Signature-256": `sha256=${sig}`,
            },
            body: item.payload,
            signal: controller.signal,
          });

          if (res.ok) {
            this.db.webhooks.markDelivered(item.id, nextAttempt, res.status);
            this.metrics?.incrementCounter("sentinel_webhooks_total", { status: "delivered" });
            summary.delivered += 1;
          } else {
            const state = this.scheduleFailure(item.id, nextAttempt, item.maxAttempts, res.status, `HTTP ${res.status}`, nowMs);
            if (state === "dead_letter") summary.deadLettered += 1;
            else summary.retried += 1;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Network error";
          const state = this.scheduleFailure(item.id, nextAttempt, item.maxAttempts, null, msg, nowMs);
          if (state === "dead_letter") summary.deadLettered += 1;
          else summary.retried += 1;
        } finally {
          clearTimeout(timer);
        }
      }
    } finally {
      this.running = false;
    }

    return summary;
  }

  async replay(userId: string, deliveryId: string): Promise<WebhookDelivery | null> {
    const reset = this.db.webhooks.replayDelivery(userId, deliveryId);
    if (!reset) return null;
    await this.processDue();
    return this.db.webhooks.getDelivery(userId, deliveryId);
  }

  private scheduleFailure(
    deliveryId: string,
    attempts: number,
    maxAttempts: number,
    statusCode: number | null,
    error: string,
    nowMs: number,
  ): "retrying" | "dead_letter" {
    const delayMs = this.baseDelayMs * Math.pow(2, Math.max(0, attempts - 1));
    const nextRetryAt = new Date(nowMs + delayMs).toISOString();
    const status = this.db.webhooks.markRetryOrDeadLetter(
      deliveryId,
      attempts,
      maxAttempts,
      statusCode,
      error,
      nextRetryAt,
    );
    this.metrics?.incrementCounter("sentinel_webhooks_total", { status });
    return status === "dead_letter" ? "dead_letter" : "retrying";
  }
}
