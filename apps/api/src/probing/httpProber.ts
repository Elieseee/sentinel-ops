import { evaluateAssertions, type AssertionResult, type Monitor, type MonitorAssertion } from "@sentinel-ops/shared";

export interface ProbeResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  tlsDaysRemaining: number | null;
  assertionResults: AssertionResult[];
  error: string | null;
}

function buildEffectiveAssertions(monitor: Monitor): MonitorAssertion[] {
  const list: MonitorAssertion[] = [...monitor.assertions];
  if (!list.some((a) => a.type === "status")) {
    list.unshift({ type: "status", expected: monitor.expectedStatus });
  }
  if (monitor.expectedBody && !list.some((a) => a.type === "body_contains")) {
    list.push({ type: "body_contains", expected: monitor.expectedBody });
  }
  return list;
}

function collectHeaders(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export async function runHttpProbe(
  monitor: Monitor,
  fetchImpl: typeof fetch = fetch,
): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), monitor.timeoutMs);
  const started = performance.now();

  try {
    const res = await fetchImpl(monitor.target || monitor.url, {
      method: monitor.method,
      headers: monitor.headers,
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const headers = collectHeaders(res);
    const shouldReadBody =
      monitor.method === "GET" &&
      (Boolean(monitor.expectedBody) ||
        monitor.assertions.some((a) => a.type === "body_contains" || a.type === "body_regex" || a.type === "json_path"));
    const body = shouldReadBody ? await res.text() : "";

    const assertions = buildEffectiveAssertions(monitor);
    const assertionResults = evaluateAssertions(assertions, {
      statusCode: res.status,
      body,
      headers,
      latencyMs,
      tlsDaysRemaining: null,
      dnsRecords: [],
    });

    const firstFailed = assertionResults.find((r) => !r.passed);
    return {
      ok: !firstFailed,
      statusCode: res.status,
      latencyMs,
      tlsDaysRemaining: null,
      assertionResults,
      error: firstFailed ? firstFailed.message : null,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? `Timeout after ${monitor.timeoutMs} ms`
          : err.message
        : "Network failure";
    return {
      ok: false,
      statusCode: null,
      latencyMs,
      tlsDaysRemaining: null,
      assertionResults: [],
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
