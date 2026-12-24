import {
  computeConsecutiveFailures,
  computeConsecutiveSuccesses,
  type CheckRecord,
  type Incident,
  type Monitor,
} from "@sentinel-ops/shared";
import type { SentinelDb } from "../db/index.js";
import type { MetricsRegistry } from "../observability/metrics.js";
import type { SseBroker } from "../sse.js";
import { enqueueWebhookEvent, type WebhookWorker } from "../workers/webhookWorker.js";
import { runDnsProbe, type DnsResolver } from "./dnsProber.js";
import { runHttpProbe, type ProbeResult } from "./httpProber.js";
import { runTcpProbe } from "./tcpProber.js";
import { runTlsProbe } from "./tlsProber.js";

export type { ProbeResult };

export interface ProbeDependencies {
  fetchImpl?: typeof fetch;
  dnsResolver?: DnsResolver;
  metrics?: MetricsRegistry;
  webhookWorker?: WebhookWorker;
}

export async function runProbe(
  monitor: Monitor,
  fetchOrDeps: typeof fetch | ProbeDependencies = fetch,
): Promise<ProbeResult> {
  const deps: ProbeDependencies =
    typeof fetchOrDeps === "function" ? { fetchImpl: fetchOrDeps } : fetchOrDeps;

  if (monitor.protocol === "tcp") return runTcpProbe(monitor);
  if (monitor.protocol === "dns") return runDnsProbe(monitor, deps.dnsResolver);
  if (monitor.protocol === "tls") return runTlsProbe(monitor);
  return runHttpProbe(monitor, deps.fetchImpl ?? fetch);
}

export async function executeMonitorCheck(
  db: SentinelDb,
  sse: SseBroker,
  monitor: Monitor,
  fetchOrDeps: typeof fetch | ProbeDependencies = fetch,
): Promise<{ check: CheckRecord; incident: Incident | null; resolved: Incident[] }> {
  const deps: ProbeDependencies =
    typeof fetchOrDeps === "function" ? { fetchImpl: fetchOrDeps } : fetchOrDeps;

  const result = await runProbe(monitor, deps);
  const suppressed = db.maintenance.isMonitorInMaintenance(monitor.userId, monitor.id);
  const check = db.checks.record({
    monitorId: monitor.id,
    protocol: monitor.protocol,
    region: monitor.region,
    ok: result.ok,
    statusCode: result.statusCode,
    latencyMs: result.latencyMs,
    tlsDaysRemaining: result.tlsDaysRemaining,
    assertionResults: result.assertionResults,
    suppressedByMaintenance: suppressed,
    error: result.error,
  });

  deps.metrics?.recordProbe(monitor.protocol, result.ok, result.latencyMs);
  const timestamp = new Date().toISOString();
  sse.broadcast(monitor.userId, { type: "check", payload: check, timestamp });

  let incident: Incident | null = null;
  let resolved: Incident[] = [];

  if (suppressed) {
    return { check, incident, resolved };
  }

  const recent = db.checks.listByMonitor(monitor.id, Math.max(monitor.failureThreshold, monitor.recoveryThreshold, 5));

  if (!result.ok) {
    const streak = computeConsecutiveFailures(recent);
    if (streak >= monitor.failureThreshold) {
      incident = db.incidents.openIfNeeded(monitor, result.error ?? "Check failed");
      if (incident) {
        deps.metrics?.incrementCounter("sentinel_incidents_opened_total", { severity: incident.severity });
        sse.broadcast(monitor.userId, { type: "incident", payload: incident, timestamp });
        enqueueWebhookEvent(db, monitor.userId, "incident.opened", incident);
        void deps.webhookWorker?.processDue();
      }
    }
  } else {
    const streak = computeConsecutiveSuccesses(recent);
    if (streak >= monitor.recoveryThreshold) {
      resolved = db.incidents.resolveForMonitor(monitor.id, monitor.userId);
      for (const item of resolved) {
        deps.metrics?.incrementCounter("sentinel_incidents_resolved_total", { severity: item.severity });
        sse.broadcast(monitor.userId, { type: "incident", payload: item, timestamp });
        enqueueWebhookEvent(db, monitor.userId, "incident.resolved", item);
      }
      if (resolved.length > 0) void deps.webhookWorker?.processDue();
    }
  }

  return { check, incident, resolved };
}
