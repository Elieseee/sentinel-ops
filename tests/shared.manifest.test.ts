import { describe, expect, it } from "vitest";
import {
  computeManifestDiff,
  parseSentinelYaml,
  stringifySentinelYaml,
  validateMaintenanceInput,
  validateManifest,
  validateMonitorInput,
  validateStatusPageInput,
  validateWebhookInput,
  type Monitor,
} from "@sentinel-ops/shared";

describe("shared manifest & validators", () => {
  it("round-trips sentinel.yaml through stringify and parse", () => {
    const yaml = stringifySentinelYaml({
      version: 1,
      monitors: [
        {
          name: "Edge API",
          protocol: "http",
          target: "https://api.example.com/health",
          intervalSec: 30,
          expectedStatus: 200,
          sloTargetPct: 99.95,
          tags: ["edge", "critical"],
        },
        {
          name: "DB TCP",
          protocol: "tcp",
          target: "db.internal:5432",
          intervalSec: 60,
        },
      ],
    });
    const parsed = parseSentinelYaml(yaml);
    const validated = validateManifest(parsed);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.monitors).toHaveLength(2);
      expect(validated.data.monitors[0].tags).toEqual(["edge", "critical"]);
      expect(validated.data.monitors[1].protocol).toBe("tcp");
    }
  });

  it("rejects duplicate monitor names in manifest", () => {
    const res = validateManifest({
      version: 1,
      monitors: [
        { name: "Dup", protocol: "http", target: "https://a.example.com" },
        { name: "Dup", protocol: "http", target: "https://b.example.com" },
      ],
    });
    expect(res.ok).toBe(false);
  });

  it("computes create, update, delete, and unchanged manifest diff", () => {
    const existing: Monitor[] = [
      {
        id: "m1",
        userId: "u1",
        name: "Same",
        protocol: "http",
        url: "https://same.example.com",
        target: "https://same.example.com",
        method: "GET",
        headers: {},
        intervalSec: 30,
        timeoutMs: 5000,
        expectedStatus: 200,
        expectedBody: null,
        assertions: [],
        failureThreshold: 1,
        recoveryThreshold: 1,
        sloTargetPct: 99.9,
        tags: [],
        region: "eu-west-1",
        enabled: true,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "m2",
        userId: "u1",
        name: "Changed",
        protocol: "http",
        url: "https://old.example.com",
        target: "https://old.example.com",
        method: "GET",
        headers: {},
        intervalSec: 30,
        timeoutMs: 5000,
        expectedStatus: 200,
        expectedBody: null,
        assertions: [],
        failureThreshold: 1,
        recoveryThreshold: 1,
        sloTargetPct: 99.9,
        tags: [],
        region: "eu-west-1",
        enabled: true,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "m3",
        userId: "u1",
        name: "Removed",
        protocol: "tcp",
        url: "db:5432",
        target: "db:5432",
        method: "GET",
        headers: {},
        intervalSec: 30,
        timeoutMs: 5000,
        expectedStatus: 200,
        expectedBody: null,
        assertions: [],
        failureThreshold: 1,
        recoveryThreshold: 1,
        sloTargetPct: 99.9,
        tags: [],
        region: "eu-west-1",
        enabled: true,
        createdAt: "",
        updatedAt: "",
      },
    ];

    const diff = computeManifestDiff(
      {
        version: 1,
        monitors: [
          { name: "Same", protocol: "http", target: "https://same.example.com" },
          { name: "Changed", protocol: "http", target: "https://new.example.com" },
          { name: "Added", protocol: "dns", target: "api.example.com" },
        ],
      },
      existing,
      { prune: true },
    );
    expect(diff.unchanged).toEqual(["Same"]);
    expect(diff.create.map((m) => m.name)).toEqual(["Added"]);
    expect(diff.update[0].changes).toContain("target");
    expect(diff.delete.map((m) => m.name)).toEqual(["Removed"]);
  });

  it("validates monitor, webhook, maintenance, and status page inputs", () => {
    expect(validateMonitorInput({ name: "TCP", protocol: "tcp", target: "bad-target" }).ok).toBe(false);
    expect(validateMonitorInput({ name: "TCP", protocol: "tcp", target: "db.internal:5432" }).ok).toBe(true);
    expect(validateMonitorInput({ name: "DNS", protocol: "dns", target: "example.com" }).ok).toBe(true);
    expect(validateMonitorInput({ name: "TLS", protocol: "tls", target: "example.com:443" }).ok).toBe(true);
    expect(validateMonitorInput({ name: "Bad", protocol: "ftp" as never, target: "x" }).ok).toBe(false);

    expect(validateWebhookInput({ name: "WH", url: "ftp://bad", secret: "12345678" }).ok).toBe(false);
    expect(validateWebhookInput({ name: "WH", url: "https://hooks.example.com", secret: "123" }).ok).toBe(false);
    expect(validateWebhookInput({ name: "WH", url: "https://hooks.example.com", secret: "12345678" }).ok).toBe(true);

    expect(
      validateMaintenanceInput({
        name: "Bad",
        startsAt: "2026-12-24T12:00:00Z",
        endsAt: "2026-12-24T11:00:00Z",
      }).ok,
    ).toBe(false);
    expect(
      validateMaintenanceInput({
        name: "Good",
        startsAt: "2026-12-24T10:00:00Z",
        endsAt: "2026-12-24T12:00:00Z",
      }).ok,
    ).toBe(true);

    expect(validateStatusPageInput({ slug: "INVALID SLUG", title: "T" }).ok).toBe(false);
    expect(validateStatusPageInput({ slug: "core-platform", title: "Core" }).ok).toBe(true);
  });
});
