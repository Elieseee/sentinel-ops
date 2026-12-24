import { describe, expect, it } from "vitest";
import { generatePostMortem, type Incident } from "@sentinel-ops/shared";

describe("post-mortem generator", () => {
  const baseIncident: Incident = {
    id: "inc-123",
    monitorId: "m1",
    monitorName: "Edge API",
    userId: "u1",
    status: "resolved",
    severity: "sev1",
    title: "Edge API timeout outage",
    error: "Timeout after 5000 ms",
    assignedTo: "oncall",
    escalationLevel: 1,
    rootCause: null,
    impactSummary: null,
    postmortemMd: null,
    startedAt: "2026-12-24T10:00:00Z",
    acknowledgedAt: "2026-12-24T10:03:00Z",
    resolvedAt: "2026-12-24T10:15:00Z",
  };

  it("generates structured markdown with timeout root cause hypothesis", () => {
    const report = generatePostMortem(
      baseIncident,
      null,
      [{ id: "e1", incidentId: "inc-123", kind: "note", actor: "ops", message: "Scaled replicas", createdAt: "2026-12-24T10:05:00Z" }],
      [
        {
          id: "c1",
          monitorId: "m1",
          protocol: "http",
          region: "eu-west-1",
          ok: false,
          statusCode: null,
          latencyMs: 5001,
          tlsDaysRemaining: null,
          assertionResults: [],
          suppressedByMaintenance: false,
          error: "Timeout after 5000 ms",
          checkedAt: "2026-12-24T10:00:00Z",
        },
      ],
    );
    expect(report.durationMinutes).toBe(15);
    expect(report.rootCause.toLowerCase()).toContain("timeout");
    expect(report.markdown).toContain("# Post-Mortem: Edge API timeout outage");
    expect(report.markdown).toContain("Scaled replicas");
    expect(report.actionItems.length).toBeGreaterThanOrEqual(2);
  });

  it("classifies TLS and DNS failure root causes", () => {
    const tls = generatePostMortem({ ...baseIncident, error: "TLS cert expired" }, null, [], []);
    expect(tls.rootCause.toLowerCase()).toContain("tls");

    const dns = generatePostMortem({ ...baseIncident, error: "DNS ENOTFOUND" }, null, [], []);
    expect(dns.rootCause.toLowerCase()).toContain("dns");
  });
});
