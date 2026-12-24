import type { Incident, ManifestDiffPlan, MonitorWithStats, WebhookDelivery } from "@sentinel-ops/shared";

export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const renderRow = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i])).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  return [renderRow(headers), sep, ...rows.map(renderRow)].join("\n");
}

export function formatMonitors(monitors: readonly MonitorWithStats[]): string {
  if (monitors.length === 0) return "No monitors configured.";
  return formatTable(
    ["STATUS", "PROTOCOL", "NAME", "TARGET", "UPTIME", "P95", "SLO"],
    monitors.map((m) => [
      `[${m.status.toUpperCase()}]`,
      m.protocol.toUpperCase(),
      m.name,
      m.target,
      `${m.uptimePct.toFixed(2)}%`,
      `${m.p95LatencyMs}ms`,
      `${m.slo.status} (${m.slo.errorBudgetRemainingPct}%)`,
    ]),
  );
}

export function formatIncidents(incidents: readonly Incident[]): string {
  if (incidents.length === 0) return "No incidents found.";
  return formatTable(
    ["ID", "SEVERITY", "STATUS", "MONITOR", "STARTED"],
    incidents.map((i) => [
      i.id.slice(0, 8),
      i.severity.toUpperCase(),
      i.status,
      i.monitorName,
      i.startedAt,
    ]),
  );
}

export function formatDeliveries(deliveries: readonly WebhookDelivery[]): string {
  if (deliveries.length === 0) return "No webhook deliveries found.";
  return formatTable(
    ["ID", "STATUS", "EVENT", "WEBHOOK", "ATTEMPTS", "LAST CODE"],
    deliveries.map((d) => [
      d.id.slice(0, 8),
      d.status,
      d.event,
      d.webhookName,
      `${d.attempts}/${d.maxAttempts}`,
      d.lastStatusCode === null ? "-" : String(d.lastStatusCode),
    ]),
  );
}

export function formatDiffPlan(plan: ManifestDiffPlan): string {
  const lines: string[] = [];
  for (const m of plan.create) lines.push(`  + create  ${m.name} (${m.protocol} ${m.target})`);
  for (const u of plan.update) lines.push(`  ~ update  ${u.name} [${u.changes.join(", ")}]`);
  for (const d of plan.delete) lines.push(`  - delete  ${d.name}`);
  if (plan.unchanged.length > 0) lines.push(`  = ${plan.unchanged.length} monitor(s) unchanged`);
  if (lines.length === 0) return "No changes detected.";
  return lines.join("\n");
}
