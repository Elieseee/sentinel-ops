import { createHmac, timingSafeEqual } from "node:crypto";

export interface ParsedWebhookHeaders {
  event: string | null;
  deliveryId: string | null;
  attempt: number | null;
  timestamp: string | null;
  signature: string | null;
}

export function signWebhookPayload(payload: string, signingKey: string, timestamp: string): string {
  return createHmac("sha256", signingKey).update(`${timestamp}.${payload}`).digest("hex");
}

export function verifyWebhookSignature(
  payload: string,
  signingKey: string,
  timestamp: string,
  signature: string,
): boolean {
  const expectedHex = signWebhookPayload(payload, signingKey, timestamp);
  const cleanSig = signature.startsWith("sha256=") ? signature.slice(7) : signature;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(cleanSig, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function parseWebhookHeaders(
  headers: Record<string, string | string[] | undefined>,
): ParsedWebhookHeaders {
  const get = (key: string): string | null => {
    const lower = key.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) {
        return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
      }
    }
    return null;
  };
  const attemptRaw = get("x-sentinel-attempt");
  return {
    event: get("x-sentinel-event"),
    deliveryId: get("x-sentinel-delivery-id"),
    attempt: attemptRaw ? Number(attemptRaw) : null,
    timestamp: get("x-sentinel-timestamp"),
    signature: get("x-sentinel-signature-256"),
  };
}
