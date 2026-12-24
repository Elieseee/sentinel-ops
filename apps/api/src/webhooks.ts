import { createHmac, timingSafeEqual } from "node:crypto";

export interface WebhookRecord {
  id: string;
  userId: string;
  name: string;
  url: string;
  secret: string;
  enabled: boolean;
  createdAt: string;
}

export function signWebhookPayload(payload: string, secret: string, timestamp: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

export function verifyWebhookSignature(
  payload: string,
  secret: string,
  timestamp: string,
  signature: string,
): boolean {
  const expectedHex = signWebhookPayload(payload, secret, timestamp);
  const cleanSig = signature.startsWith("sha256=") ? signature.slice(7) : signature;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(cleanSig, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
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
      const signature = signWebhookPayload(payload, target.secret, timestamp);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        await fetchImpl(target.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Sentinel-Event": event,
            "X-Sentinel-Timestamp": timestamp,
            "X-Sentinel-Signature-256": `sha256=${signature}`,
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
