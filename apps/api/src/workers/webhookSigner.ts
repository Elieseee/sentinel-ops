import { createHmac, timingSafeEqual } from "node:crypto";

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
