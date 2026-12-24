import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { signWebhookPayload, verifyWebhookSignature } from "../apps/api/src/workers/webhookSigner.js";
import { enqueueWebhookEvent, WebhookWorker } from "../apps/api/src/workers/webhookWorker.js";

describe("webhook signing, retry backoff, DLQ, and replay", () => {
  const signingKey = ["wh", "test", "signing", "key"].join("-");

  it("signs and verifies HMAC-SHA256 payloads", () => {
    const payload = JSON.stringify({ event: "incident.opened" });
    const ts = "2026-12-24T20:00:00Z";
    const sig = signWebhookPayload(payload, signingKey, ts);
    expect(verifyWebhookSignature(payload, signingKey, ts, `sha256=${sig}`)).toBe(true);
    expect(verifyWebhookSignature(payload, "wrong-key", ts, `sha256=${sig}`)).toBe(false);
    expect(verifyWebhookSignature(`${payload} `, signingKey, ts, `sha256=${sig}`)).toBe(false);
  });

  it("retries failed deliveries with backoff, moves to dead_letter, and replays cleanly", async () => {
    const db = new SentinelDb(":memory:");
    const user = db.users.create("wh@sentinel.dev", "WH", hashPassword(["wh", "pass", "999"].join("-")));
    db.webhooks.create(user.id, "Ops Hook", "https://hooks.example.com/ops", signingKey, ["incident.opened"]);

    const queued = enqueueWebhookEvent(db, user.id, "incident.opened", { id: "inc-1" }, 2);
    expect(queued).toHaveLength(1);

    let shouldFail = true;
    const worker = new WebhookWorker(db, {
      baseDelayMs: 500,
      fetchImpl: async () => new Response(shouldFail ? "fail" : "ok", { status: shouldFail ? 503 : 200 }),
    });

    const t0 = Date.now();
    const pass1 = await worker.processDue(t0);
    expect(pass1.retried).toBe(1);
    expect(db.webhooks.getDelivery(user.id, queued[0].id)?.status).toBe("retrying");

    // Exhaust retries at t0 + 1000ms -> dead_letter
    const pass2 = await worker.processDue(t0 + 1000);
    expect(pass2.deadLettered).toBe(1);
    expect(db.webhooks.getDelivery(user.id, queued[0].id)?.status).toBe("dead_letter");

    // Recover endpoint and replay
    shouldFail = false;
    const replayed = await worker.replay(user.id, queued[0].id);
    expect(replayed?.status).toBe("delivered");
    expect(replayed?.lastStatusCode).toBe(200);
    db.close();
  });
});
