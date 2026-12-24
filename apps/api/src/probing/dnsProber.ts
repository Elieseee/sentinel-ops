import { resolve4 } from "node:dns/promises";
import { evaluateAssertions, type Monitor } from "@sentinel-ops/shared";
import type { ProbeResult } from "./httpProber.js";

export type DnsResolver = (hostname: string) => Promise<string[]>;

export async function runDnsProbe(
  monitor: Monitor,
  resolver: DnsResolver = (h) => resolve4(h),
): Promise<ProbeResult> {
  const host = monitor.target.split(":")[0].trim();
  const started = performance.now();

  try {
    const records = await resolver(host);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (records.length === 0) {
      return {
        ok: false,
        statusCode: null,
        latencyMs,
        tlsDaysRemaining: null,
        assertionResults: [],
        error: `DNS lookup returned no records for ${host}`,
      };
    }

    const assertionResults = evaluateAssertions(monitor.assertions, {
      statusCode: null,
      body: "",
      headers: {},
      latencyMs,
      tlsDaysRemaining: null,
      dnsRecords: records,
    });
    const firstFailed = assertionResults.find((r) => !r.passed);
    return {
      ok: !firstFailed,
      statusCode: null,
      latencyMs,
      tlsDaysRemaining: null,
      assertionResults,
      error: firstFailed ? firstFailed.message : null,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const message = err instanceof Error ? err.message : "DNS resolution failure";
    return {
      ok: false,
      statusCode: null,
      latencyMs,
      tlsDaysRemaining: null,
      assertionResults: [],
      error: `DNS error: ${message}`,
    };
  }
}
