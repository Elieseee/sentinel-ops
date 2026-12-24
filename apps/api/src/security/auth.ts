import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { UserRole } from "@sentinel-ops/shared";

export interface JwtClaims {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  jti: string;
  iat: number;
  exp: number;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(pad), "base64");
}

export function hashPassword(password: string): string {
  if (password.length < 6) {
    throw new Error("Password must be at least 6 characters long.");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function signJwt(
  payload: { sub: string; email: string; name: string; role?: UserRole },
  secret: string,
  expiresInSec = 86400,
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: JwtClaims = {
    sub: payload.sub,
    email: payload.email,
    name: payload.name,
    role: payload.role ?? "owner",
    jti: randomUUID(),
    iat: now,
    exp: now + expiresInSec,
  };
  const body = toBase64Url(JSON.stringify(claims));
  const sig = createHmac("sha256", secret).update(`${header}.${body}`).digest();
  return `${header}.${body}.${toBase64Url(sig)}`;
}

export function verifyJwt(token: string, secret: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sigPart] = parts;
  const expectedSig = createHmac("sha256", secret).update(`${header}.${body}`).digest();
  const actualSig = fromBase64Url(sigPart);
  if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }
  try {
    const claims = JSON.parse(fromBase64Url(body).toString("utf8")) as JwtClaims;
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.sub !== "string" || typeof claims.exp !== "number" || claims.exp <= now) {
      return null;
    }
    if (!claims.role) claims.role = "owner";
    if (!claims.jti) claims.jti = "";
    return claims;
  } catch {
    return null;
  }
}
