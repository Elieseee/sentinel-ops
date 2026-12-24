import { computeManifestDiff, type ManifestDiffPlan, type ManifestSpec } from "@sentinel-ops/shared";
import type { SentinelDb } from "../db/index.js";

export function planManifestApply(
  db: SentinelDb,
  userId: string,
  manifest: ManifestSpec,
  prune = false,
): ManifestDiffPlan {
  const current = db.monitors.listByUser(userId);
  return computeManifestDiff(manifest, current, { prune });
}

export function executeManifestApply(
  db: SentinelDb,
  userId: string,
  actor: string,
  manifest: ManifestSpec,
  prune = false,
): { plan: ManifestDiffPlan; applied: { created: number; updated: number; deleted: number } } {
  const plan = planManifestApply(db, userId, manifest, prune);
  const applied = { created: 0, updated: 0, deleted: 0 };

  db.conn.transaction(() => {
    for (const spec of plan.create) {
      const created = db.monitors.create(userId, {
        name: spec.name,
        protocol: spec.protocol,
        target: spec.target,
        url: spec.target,
        method: spec.method,
        intervalSec: spec.intervalSec,
        timeoutMs: spec.timeoutMs,
        expectedStatus: spec.expectedStatus,
        expectedBody: spec.expectedBody,
        failureThreshold: spec.failureThreshold,
        recoveryThreshold: spec.recoveryThreshold,
        sloTargetPct: spec.sloTargetPct,
        tags: spec.tags,
        region: spec.region,
        assertions: spec.assertions,
      });
      db.audit.record(userId, actor, "monitor.apply.create", "monitor", created.id, { name: created.name });
      applied.created += 1;
    }

    for (const item of plan.update) {
      db.monitors.update(userId, item.id, {
        protocol: item.spec.protocol,
        target: item.spec.target,
        url: item.spec.target,
        method: item.spec.method,
        intervalSec: item.spec.intervalSec,
        timeoutMs: item.spec.timeoutMs,
        expectedStatus: item.spec.expectedStatus,
        expectedBody: item.spec.expectedBody,
        failureThreshold: item.spec.failureThreshold,
        recoveryThreshold: item.spec.recoveryThreshold,
        sloTargetPct: item.spec.sloTargetPct,
        tags: item.spec.tags,
        region: item.spec.region,
        assertions: item.spec.assertions,
      });
      db.audit.record(userId, actor, "monitor.apply.update", "monitor", item.id, { changes: item.changes });
      applied.updated += 1;
    }

    for (const item of plan.delete) {
      db.monitors.delete(userId, item.id);
      db.audit.record(userId, actor, "monitor.apply.delete", "monitor", item.id, { name: item.name });
      applied.deleted += 1;
    }
  });

  return { plan, applied };
}
