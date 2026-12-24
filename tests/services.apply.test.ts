import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { executeManifestApply, planManifestApply } from "../apps/api/src/services/applyService.js";

describe("applyService (Monitoring-as-Code)", () => {
  it("plans, applies, updates idempotently, and prunes monitors with audit logs", () => {
    const db = new SentinelDb(":memory:");
    const user = db.users.create("iac@sentinel.dev", "IaC", hashPassword(["iac", "pass", "123"].join("-")));

    const v1 = {
      version: 1,
      monitors: [
        { name: "Edge", protocol: "http" as const, target: "https://edge.example.com", sloTargetPct: 99.9 },
        { name: "Cache", protocol: "tcp" as const, target: "redis:6379" },
      ],
    };
    const plan1 = planManifestApply(db, user.id, v1, false);
    expect(plan1.create).toHaveLength(2);

    const res1 = executeManifestApply(db, user.id, "ci-bot", v1, false);
    expect(res1.applied).toEqual({ created: 2, updated: 0, deleted: 0 });

    // Re-applying identical manifest makes zero mutations
    const resSame = executeManifestApply(db, user.id, "ci-bot", v1, false);
    expect(resSame.applied).toEqual({ created: 0, updated: 0, deleted: 0 });
    expect(resSame.plan.unchanged).toHaveLength(2);

    // Update Edge and prune Cache
    const v2 = {
      version: 1,
      monitors: [{ name: "Edge", protocol: "http" as const, target: "https://edge-v2.example.com", sloTargetPct: 99.95 }],
    };
    const res2 = executeManifestApply(db, user.id, "ci-bot", v2, true);
    expect(res2.applied).toEqual({ created: 0, updated: 1, deleted: 1 });
    expect(db.monitors.listByUser(user.id)).toHaveLength(1);
    expect(db.audit.list(user.id).length).toBeGreaterThanOrEqual(4);
    db.close();
  });
});
