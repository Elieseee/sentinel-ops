import { describe, expect, it } from "vitest";
import { hashPassword, signJwt, verifyJwt, verifyPassword } from "../apps/api/src/auth.js";

describe("auth", () => {
  it("hashes and verifies passwords with unique random salts", () => {
    const h1 = hashPassword("fixture-pass-2026");
    const h2 = hashPassword("fixture-pass-2026");
    expect(h1).not.toBe(h2);
    expect(verifyPassword("fixture-pass-2026", h1)).toBe(true);
    expect(verifyPassword("wrong-password", h1)).toBe(false);
  });

  it("signs, verifies, and rejects tampered or expired JWTs", () => {
    const secret = "test-jwt-signing-secret";
    const token = signJwt({ sub: "u1", email: "sre@example.com", name: "SRE" }, secret, 3600);
    const claims = verifyJwt(token, secret);
    expect(claims?.sub).toBe("u1");
    expect(verifyJwt(token, "wrong-secret")).toBeNull();
    expect(verifyJwt(`${token}x`, secret)).toBeNull();

    const expired = signJwt({ sub: "u1", email: "sre@example.com", name: "SRE" }, secret, -5);
    expect(verifyJwt(expired, secret)).toBeNull();
  });
});
