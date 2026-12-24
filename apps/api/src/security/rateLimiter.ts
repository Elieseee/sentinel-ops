export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSec: number;
}

interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

export class TokenBucketLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly refillPerMs: number;
  private lastCleanupMs = Date.now();

  constructor(options: { capacity?: number; windowMs?: number } = {}) {
    this.capacity = Math.max(1, options.capacity ?? 120);
    const windowMs = Math.max(1000, options.windowMs ?? 60_000);
    this.refillPerMs = this.capacity / windowMs;
  }

  consume(key: string, nowMs = Date.now()): RateLimitResult {
    this.maybeCleanup(nowMs);
    const existing = this.buckets.get(key);
    const bucket: Bucket = existing ?? { tokens: this.capacity, lastRefillMs: nowMs };

    const elapsed = Math.max(0, nowMs - bucket.lastRefillMs);
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);
    bucket.lastRefillMs = nowMs;

    const allowed = bucket.tokens >= 1;
    if (allowed) {
      bucket.tokens -= 1;
    }
    this.buckets.set(key, bucket);

    const missing = Math.max(0, this.capacity - bucket.tokens);
    const resetSec = Math.ceil(missing / this.refillPerMs / 1000);

    return {
      allowed,
      limit: this.capacity,
      remaining: Math.floor(bucket.tokens),
      resetSec,
    };
  }

  size(): number {
    return this.buckets.size;
  }

  clear(): void {
    this.buckets.clear();
  }

  private maybeCleanup(nowMs: number): void {
    if (nowMs - this.lastCleanupMs < 60_000) return;
    this.lastCleanupMs = nowMs;
    const staleThreshold = nowMs - 300_000;
    for (const [key, bucket] of this.buckets) {
      if (bucket.lastRefillMs < staleThreshold) {
        this.buckets.delete(key);
      }
    }
  }
}
