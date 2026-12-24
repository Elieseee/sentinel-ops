import { describe, expect, it } from "vitest";
import type { Monitor } from "@sentinel-ops/shared";
import { runProbe } from "../apps/api/src/prober.js";

const sampleMonitor: Monitor = {
  id: "m1",
  userId: "u1",
  name: "API",
  url: "https://api.example.com/health",
  method: "GET",
  intervalSec: 30,
  timeoutMs: 2000,
  expectedStatus: 200,
  expectedBody: "healthy",
  enabled: true,
  createdAt: new Date().toISOString(),
};

describe("prober", () => {
  it("passes when status and expected body match", async () => {
    const fakeFetch = (async () => new Response("service healthy", { status: 200 })) as typeof fetch;
    const res = await runProbe(sampleMonitor, fakeFetch);
    expect(res.ok).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.error).toBeNull();
  });

  it("fails on unexpected HTTP status or missing body marker", async () => {
    const badStatus = (async () => new Response("healthy", { status: 503 })) as typeof fetch;
    const r1 = await runProbe(sampleMonitor, badStatus);
    expect(r1.ok).toBe(false);
    expect(r1.error).toContain("503");

    const badBody = (async () => new Response("degraded", { status: 200 })) as typeof fetch;
    const r2 = await runProbe(sampleMonitor, badBody);
    expect(r2.ok).toBe(false);
    expect(r2.error).toContain("healthy");
  });

  it("handles network errors gracefully", async () => {
    const failingFetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;
    const res = await runProbe(sampleMonitor, failingFetch);
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBeNull();
    expect(res.error).toContain("ECONNREFUSED");
  });
});
