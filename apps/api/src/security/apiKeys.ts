import { createHash, randomBytes } from "node:crypto";

export interface GeneratedApiKey {
  plaintext: string;
  prefix: string;
  hash: string;
}

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

export function generateApiKey(): GeneratedApiKey {
  const shortId = randomBytes(4).toString("hex");
  const entropy = randomBytes(16).toString("hex");
  const prefix = `sop_live_${shortId}`;
  const plaintext = `${prefix}_${entropy}`;
  return {
    plaintext,
    prefix,
    hash: hashApiKey(plaintext),
  };
}
