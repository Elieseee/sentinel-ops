import { describe, expect, it } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "../apps/api/src/webhooks.js";

describe("webhooks", () => {
  it("signs and verifies HMAC-SHA256 webhook payloads", () => {
    const payload = '{"event":"incident.opened"}';
    const secret = "webhook-fixture-secret";
    const ts = "2026-12-24T20:00:00Z";
    const sig = signWebhookPayload(payload, secret, ts);

    expect(verifyWebhookSignature(payload, secret, ts, `sha256=${sig}`)).toBe(true);
    expect(verifyWebhookSignature(payload, secret, ts, sig)).toBe(true);
    expect(verifyWebhookSignature('{"event":"tampered"}', secret, ts, sig)).toBe(false);
    expect(verifyWebhookSignature(payload, "wrong-secret", ts, sig)).toBe(false);
  });
});
