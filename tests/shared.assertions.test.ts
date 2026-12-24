import { describe, expect, it } from "vitest";
import { evaluateAssertions, extractJsonPath, type AssertionContext } from "@sentinel-ops/shared";

const sampleCtx: AssertionContext = {
  statusCode: 200,
  body: JSON.stringify({ status: "ok", services: [{ name: "db", ready: true }], latency: 42 }),
  headers: { "Content-Type": "application/json", "X-Region": "eu-west-1" },
  latencyMs: 85,
  tlsDaysRemaining: 45,
  dnsRecords: ["10.0.0.1", "edge.internal"],
};

describe("shared assertions", () => {
  it("extracts nested JSON paths and array indices", () => {
    expect(extractJsonPath(sampleCtx.body, "status")).toBe("ok");
    expect(extractJsonPath(sampleCtx.body, "$.services.0.name")).toBe("db");
    expect(extractJsonPath(sampleCtx.body, "services.0.ready")).toBe(true);
    expect(extractJsonPath(sampleCtx.body, "missing.path")).toBeUndefined();
    expect(extractJsonPath(sampleCtx.body, "services.9")).toBeUndefined();
  });

  it("evaluates HTTP status, body contains, and regex assertions", () => {
    const res = evaluateAssertions(
      [
        { type: "status", expected: 200 },
        { type: "body_contains", expected: "db" },
        { type: "body_regex", expected: '"status":"ok"' },
        { type: "body_regex", expected: "nonexistent" },
      ],
      sampleCtx,
    );
    expect(res.map((r) => r.passed)).toEqual([true, true, true, false]);
  });

  it("rejects oversized or invalid regex safely", () => {
    const res = evaluateAssertions(
      [
        { type: "body_regex", expected: "a".repeat(210) },
        { type: "body_regex", expected: "[unclosed" },
      ],
      sampleCtx,
    );
    expect(res[0].passed).toBe(false);
    expect(res[1].passed).toBe(false);
  });

  it("evaluates header_equals case-insensitively", () => {
    const res = evaluateAssertions(
      [
        { type: "header_equals", target: "x-region", expected: "EU-WEST-1" },
        { type: "header_equals", target: "x-missing", expected: "val" },
      ],
      sampleCtx,
    );
    expect(res[0].passed).toBe(true);
    expect(res[1].passed).toBe(false);
  });

  it("evaluates json_path and invalid JSON bodies", () => {
    const okRes = evaluateAssertions([{ type: "json_path", target: "services.0.name", expected: "db" }], sampleCtx);
    expect(okRes[0].passed).toBe(true);

    const badRes = evaluateAssertions([{ type: "json_path", target: "a", expected: "b" }], {
      ...sampleCtx,
      body: "not-json",
    });
    expect(badRes[0].passed).toBe(false);
  });

  it("evaluates latency_lt, tls_days_gt, and dns_contains", () => {
    const res = evaluateAssertions(
      [
        { type: "latency_lt", expected: 100 },
        { type: "latency_lt", expected: 50 },
        { type: "tls_days_gt", expected: 30 },
        { type: "tls_days_gt", expected: 60 },
        { type: "dns_contains", expected: "10.0.0.1" },
        { type: "dns_contains", expected: "99.99.99.99" },
      ],
      sampleCtx,
    );
    expect(res.map((r) => r.passed)).toEqual([true, false, true, false, true, false]);
  });
});
