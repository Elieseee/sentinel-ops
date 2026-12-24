import { generatePostMortem, type PostMortemReport } from "@sentinel-ops/shared";
import type { SentinelDb } from "../db/index.js";

export function buildAndSavePostMortem(
  db: SentinelDb,
  userId: string,
  incidentId: string,
  actor: string,
): PostMortemReport | null {
  const incident = db.incidents.getById(userId, incidentId);
  if (!incident) return null;
  const monitor = db.monitors.get(userId, incident.monitorId);
  const events = db.incidents.listEvents(incident.id);
  const checks = db.checks.listByMonitor(incident.monitorId, 40);
  const report = generatePostMortem(incident, monitor, events, checks);

  db.incidents.savePostMortem(
    userId,
    incident.id,
    report.rootCause,
    report.impactSummary,
    report.markdown,
    actor,
  );
  db.audit.record(userId, actor, "incident.postmortem.generated", "incident", incident.id);
  return report;
}
