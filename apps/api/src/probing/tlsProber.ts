import { connect } from "node:tls";
import { evaluateAssertions, type Monitor } from "@sentinel-ops/shared";
import type { ProbeResult } from "./httpProber.js";

function parseTlsTarget(target: string): { host: string; port: number } {
  const parts = target.split(":");
  const host = parts[0].trim();
  const port = parts.length === 2 ? Number(parts[1]) : 443;
  return { host, port: Number.isInteger(port) && port > 0 ? port : 443 };
}

export async function runTlsProbe(monitor: Monitor): Promise<ProbeResult> {
  const { host, port } = parseTlsTarget(monitor.target);
  const started = performance.now();

  return new Promise<ProbeResult>((resolve) => {
    let settled = false;
    const done = (result: Omit<ProbeResult, "latencyMs">) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      resolve({ ...result, latencyMs });
    };

    const socket = connect({ host, port, servername: host, rejectUnauthorized: false });
    socket.setTimeout(monitor.timeoutMs);

    socket.on("secureConnect", () => {
      const cert = socket.getPeerCertificate();
      if (!cert || !cert.valid_to) {
        done({ ok: false, statusCode: null, tlsDaysRemaining: null, assertionResults: [], error: "No peer TLS certificate returned" });
        return;
      }
      const expiryMs = Date.parse(cert.valid_to);
      const tlsDaysRemaining = Math.floor((expiryMs - Date.now()) / 86_400_000);
      const assertions = monitor.assertions.length > 0
        ? monitor.assertions
        : [{ type: "tls_days_gt" as const, expected: 7 }];

      const assertionResults = evaluateAssertions(assertions, {
        statusCode: null,
        body: "",
        headers: {},
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        tlsDaysRemaining,
        dnsRecords: [],
      });
      const firstFailed = assertionResults.find((r) => !r.passed);
      done({
        ok: !firstFailed && tlsDaysRemaining >= 0,
        statusCode: null,
        tlsDaysRemaining,
        assertionResults,
        error: firstFailed ? firstFailed.message : tlsDaysRemaining < 0 ? `TLS cert expired ${Math.abs(tlsDaysRemaining)}d ago` : null,
      });
    });

    socket.on("timeout", () =>
      done({ ok: false, statusCode: null, tlsDaysRemaining: null, assertionResults: [], error: `TLS timeout after ${monitor.timeoutMs} ms` }),
    );
    socket.on("error", (err) =>
      done({ ok: false, statusCode: null, tlsDaysRemaining: null, assertionResults: [], error: `TLS error: ${err.message}` }),
    );
  });
}
