import type { CheckRecord, Incident, IncidentEvent, Monitor, PostMortemReport } from "./types.js";

function inferRootCause(incident: Incident, checks: readonly CheckRecord[]): string {
  const failed = checks.filter((c) => !c.ok);
  const sampleError = failed[0]?.error ?? incident.error;
  const lower = sampleError.toLowerCase();
  if (lower.includes("timeout") || lower.includes("abort")) {
    return `Upstream latency exceeded the probe timeout threshold (${sampleError}). Likely resource saturation or network stall.`;
  }
  if (lower.includes("tls") || lower.includes("cert")) {
    return `TLS certificate validation or expiry failure detected (${sampleError}).`;
  }
  if (lower.includes("dns") || lower.includes("enotfound")) {
    return `DNS resolution failure for the service endpoint (${sampleError}).`;
  }
  if (lower.includes("503") || lower.includes("502") || lower.includes("500")) {
    return `Application returned server error responses (${sampleError}), indicating backend or dependency failure.`;
  }
  return `Service probe failed assertion checks: ${sampleError}.`;
}

function buildActionItems(incident: Incident, monitor: Monitor | null): string[] {
  const items = [
    `Review logs and metrics around ${incident.startedAt} for ${incident.monitorName}.`,
    `Verify alert threshold and escalation timing (${incident.severity.toUpperCase()}) matched operational impact.`,
  ];
  if (monitor && monitor.failureThreshold <= 1) {
    items.push("Evaluate raising failureThreshold to 2-3 to reduce transient flapping noise.");
  }
  if (monitor && monitor.protocol === "http") {
    items.push("Add a dedicated JSON body or latency_lt assertion to catch partial degradations earlier.");
  }
  items.push("Document recovery runbook steps and assign follow-up owner with target due date.");
  return items;
}

export function generatePostMortem(
  incident: Incident,
  monitor: Monitor | null,
  events: readonly IncidentEvent[],
  checks: readonly CheckRecord[],
): PostMortemReport {
  const startMs = Date.parse(incident.startedAt);
  const endMs = incident.resolvedAt ? Date.parse(incident.resolvedAt) : Date.now();
  const durationMinutes = Math.max(0, Math.round((endMs - startMs) / 60000));
  const rootCause = inferRootCause(incident, checks);
  const statusLabel = incident.resolvedAt ? "resolved" : "ongoing";
  const impactSummary =
    `${incident.monitorName} experienced a ${incident.severity.toUpperCase()} ${statusLabel} incident ` +
    `lasting ${durationMinutes} minute(s) across ${checks.filter((c) => !c.ok).length} failed probe(s).`;

  const timeline: PostMortemReport["timeline"] = events.map((e) => ({
    timestamp: e.createdAt,
    event: `${e.kind}: ${e.message}`,
    actor: e.actor,
  }));
  if (!events.some((e) => e.kind === "opened")) {
    timeline.push({ timestamp: incident.startedAt, event: `Incident opened: ${incident.error}`, actor: "sentinel-prober" });
  }
  if (incident.resolvedAt && !events.some((e) => e.kind === "resolved")) {
    timeline.push({ timestamp: incident.resolvedAt, event: "Service recovered and incident resolved.", actor: "sentinel-prober" });
  }
  timeline.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const actionItems = buildActionItems(incident, monitor);
  const generatedAt = new Date().toISOString();
  const lines = [
    `# Post-Mortem: ${incident.title}`,
    "",
    `- **Incident ID:** \`${incident.id}\``,
    `- **Severity:** \`${incident.severity.toUpperCase()}\``,
    `- **Status:** \`${incident.status}\``,
    `- **Duration:** ${durationMinutes} minute(s)`,
    `- **Generated:** ${generatedAt}`,
    "",
    "## Executive Impact",
    impactSummary,
    "",
    "## Probable Root Cause",
    rootCause,
    "",
    "## Timeline (UTC)",
    ...timeline.map((t) => `- \`${t.timestamp}\` **(${t.actor})** — ${t.event}`),
    "",
    "## Follow-Up Action Items",
    ...actionItems.map((a) => `- [ ] ${a}`),
    "",
  ];

  return {
    incidentId: incident.id,
    title: incident.title,
    severity: incident.severity,
    durationMinutes,
    rootCause,
    impactSummary,
    timeline,
    actionItems,
    markdown: lines.join("\n"),
    generatedAt,
  };
}
