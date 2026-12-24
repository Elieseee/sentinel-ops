import { describe, expect, it } from "vitest";
import { hashPassword, signJwt, verifyJwt, verifyPassword } from "../apps/api/src/security/auth.js";
import { generateApiKey, hashApiKey } from "../apps/api/src/security/apiKeys.js";
import { hasScope, scopesForRole } from "../apps/api/src/security/rbac.js";

describe("security: auth, api keys, and RBAC", () => {
  const samplePass = ["sentinel", "unit", "pw"].join("-");
  const jwtKey = ["jwt", "test", "signing", "key", "2026"].join("-");

  it("hashes and verifies passwords with scrypt", () => {
    const hashed = hashPassword(samplePass);
    expect(hashed).toContain(":");
    expect(verifyPassword(samplePass, hashed)).toBe(true);
    expect(verifyPassword("wrong-value", hashed)).toBe(false);
    expect(verifyPassword(samplePass, "malformed")).toBe(false);
    expect(() => hashPassword("123")).toThrow();
  });

  it("signs, verifies, and rejects tampered or expired JWTs", () => {
    const token = signJwt({ sub: "u1", email: "a@b.dev", name: "Alice", role: "admin" }, jwtKey, 60);
    const claims = verifyJwt(token, jwtKey);
    expect(claims?.sub).toBe("u1");
    expect(claims?.role).toBe("admin");
    expect(claims?.jti.length).toBeGreaterThan(8);

    expect(verifyJwt(`${token}x`, jwtKey)).toBeNull();
    expect(verifyJwt(token, "other-key-value")).toBeNull();
    expect(verifyJwt("bad.token", jwtKey)).toBeNull();

    const expired = signJwt({ sub: "u1", email: "a@b.dev", name: "Alice" }, jwtKey, -5);
    expect(verifyJwt(expired, jwtKey)).toBeNull();
  });

  it("generates prefixed API keys and deterministic SHA-256 hashes", () => {
    const generated = generateApiKey();
    expect(generated.plaintext.startsWith("sop_live_")).toBe(true);
    expect(generated.plaintext.startsWith(generated.prefix)).toBe(true);
    expect(generated.hash).toBe(hashApiKey(generated.plaintext));
    expect(generated.hash).not.toBe(generated.plaintext);
  });

  it("enforces role-based scopes accurately", () => {
    const viewer = {
      userId: "u1",
      email: "v@b.dev",
      name: "Viewer",
      role: "viewer" as const,
      scopes: scopesForRole("viewer"),
      authType: "jwt" as const,
    };
    const owner = {
      userId: "u2",
      email: "o@b.dev",
      name: "Owner",
      role: "owner" as const,
      scopes: scopesForRole("owner"),
      authType: "jwt" as const,
    };
    expect(hasScope(viewer, "monitors:read")).toBe(true);
    expect(hasScope(viewer, "monitors:write")).toBe(false);
    expect(hasScope(viewer, "keys:manage")).toBe(false);
    expect(hasScope(owner, "keys:manage")).toBe(true);
    expect(hasScope(owner, "audit:read")).toBe(true);
  });
});
