import type { SentinelDb } from "../db/index.js";
import type { SseBroker } from "../sse.js";
import { enqueueWebhookEvent, type WebhookWorker } from "./webhookWorker.js";

export class EscalationWorker {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: SentinelDb,
    private readonly sse: SseBroker,
    private readonly webhookWorker?: WebhookWorker,
  ) {}

  start(intervalMs = 15_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.evaluate();
    }, intervalMs);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  evaluate(nowMs = Date.now()): number {
    const openIncidents = this.db.incidents.listAllUnacknowledged();
    let escalatedCount = 0;

    for (const incident of openIncidents) {
      const policy = this.db.escalations.getDefaultForUser(incident.userId);
      if (!policy || policy.steps.length === 0) continue;

      const elapsedMinutes = Math.max(0, (nowMs - Date.parse(incident.startedAt)) / 60_000);
      const nextStepIndex = incident.escalationLevel;
      if (nextStepIndex >= policy.steps.length) continue;

      const step = policy.steps[nextStepIndex];
      if (elapsedMinutes < step.delayMinutes) continue;

      const nextLevel = nextStepIndex + 1;
      this.db.incidents.advanceEscalation(incident.id, nextLevel, step.target);
      const updated = this.db.incidents.getById(incident.userId, incident.id);
      if (updated) {
        this.sse.broadcast(incident.userId, {
          type: "incident",
          payload: updated,
          timestamp: new Date(nowMs).toISOString(),
        });
        enqueueWebhookEvent(this.db, incident.userId, "incident.escalated", {
          incident: updated,
          level: nextLevel,
          target: step.target,
          channel: step.channel,
        });
        void this.webhookWorker?.processDue(nowMs);
        escalatedCount += 1;
      }
    }
    return escalatedCount;
  }
}
