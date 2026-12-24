import { describe, expect, it } from "vitest";
import { TokenBucketLimiter } from "../apps/api/src/security/rateLimiter.js";

describe("TokenBucketLimiter", () => {
  it("allows burst up to capacity then throttles", () => {
    const limiter = new TokenBucketLimiter({ capacity: 3, windowMs: 10_000 });
    expect(limiter.consume("client-a", 1000).allowed).toBe(true);
    expect(limiter.consume("client-a", 1000).allowed).toBe(true);
    expect(limiter.consume("client-a", 1000).allowed).toBe(true);
    const blocked = limiter.consume("client-a", 1000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.resetSec).toBeGreaterThanOrEqual(1);
  });

  it("refills tokens over time and isolates keys", () => {
    const limiter = new TokenBucketLimiter({ capacity: 2, windowMs: 2000 });
    expect(limiter.consume("k1", 0).allowed).toBe(true);
    expect(limiter.consume("k1", 0).allowed).toBe(true);
    expect(limiter.consume("k1", 0).allowed).toBe(false);
    expect(limiter.consume("k2", 0).allowed).toBe(true);
    expect(limiter.consume("k1", 1500).allowed).toBe(true);
  });
});
