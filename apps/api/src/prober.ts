import type { CheckRecord, Incident, Monitor } from "@sentinel-ops/shared";
import type { SentinelDb } from "./db.js";
import type { SseBroker } from "./sse.js";
import { dispatchWebhooks } from "./webhooks.js";

export interface ProbeResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  error: string | null;
}

export async function runProbe(monitor: Monitor, fetchImpl: typeof fetch = fetch): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), monitor.timeoutMs);
  const started = performance.now();

  try {
    const res = await fetchImpl(monitor.url, {
      method: monitor.method,
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));

    if (res.status !== monitor.expectedStatus) {
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        error: `Expected HTTP ${monitor.expectedStatus}, received ${res.status}`,
      };
    }

    if (monitor.expectedBody && monitor.method === "GET") {
      const text = await res.text();
      if (!text.includes(monitor.expectedBody)) {
        return {
          ok: false,
          statusCode: res.status,
          latencyMs,
          error: `Response body missing expected marker '${monitor.expectedBody}'`,
        };
      }
    }

    return { ok: true, statusCode: res.status, latencyMs, error: null };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? `Timeout after ${monitor.timeoutMs} ms`
          : err.message
        : "Network failure";
    return { ok: false, statusCode: null, latencyMs, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function executeMonitorCheck(
  db: SentinelDb,
  sse: SseBroker,
  monitor: Monitor,
  fetchImpl: typeof fetch = fetch,
): Promise<{ check: CheckRecord; incident: Incident | null; resolved: Incident[] }> {
  const result = await runProbe(monitor, fetchImpl);
  const check = db.recordCheck(
    monitor.id,
    result.ok,
    result.statusCode,
    result.latencyMs,
    result.error,
  );
  const timestamp = new Date().toISOString();
  sse.broadcast(monitor.userId, { type: "check", payload: check, timestamp });

  let incident: Incident | null = null;
  let resolved: Incident[] = [];
  const targets = db.listWebhookRecords(monitor.userId);

  if (!result.ok) {
    incident = db.openIncidentIfNeeded(monitor, result.error ?? "Check failed");
    if (incident) {
      sse.broadcast(monitor.userId, { type: "incident", payload: incident, timestamp });
      void dispatchWebhooks(targets, "incident.opened", incident, fetchImpl);
    }
  } else {
    resolved = db.resolveOpenIncidents(monitor.id, monitor.userId);
    for (const item of resolved) {
      sse.broadcast(monitor.userId, { type: "incident", payload: item, timestamp });
      void dispatchWebhooks(targets, "incident.resolved", item, fetchImpl);
    }
  }

  return { check, incident, resolved };
}
