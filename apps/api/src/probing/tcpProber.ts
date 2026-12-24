import { createConnection } from "node:net";
import type { Monitor } from "@sentinel-ops/shared";
import type { ProbeResult } from "./httpProber.js";

function parseHostPort(target: string): { host: string; port: number } | null {
  const idx = target.lastIndexOf(":");
  if (idx <= 0) return null;
  const host = target.slice(0, idx).trim();
  const port = Number(target.slice(idx + 1));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

export async function runTcpProbe(monitor: Monitor): Promise<ProbeResult> {
  const parsed = parseHostPort(monitor.target);
  if (!parsed) {
    return {
      ok: false,
      statusCode: null,
      latencyMs: 0,
      tlsDaysRemaining: null,
      assertionResults: [],
      error: `Invalid TCP target '${monitor.target}' (expected host:port)`,
    };
  }

  const started = performance.now();
  return new Promise<ProbeResult>((resolve) => {
    let settled = false;
    const finish = (ok: boolean, error: string | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      resolve({ ok, statusCode: null, latencyMs, tlsDaysRemaining: null, assertionResults: [], error });
    };

    const socket = createConnection({ host: parsed.host, port: parsed.port });
    socket.setTimeout(monitor.timeoutMs);
    socket.on("connect", () => finish(true, null));
    socket.on("timeout", () => finish(false, `TCP timeout after ${monitor.timeoutMs} ms`));
    socket.on("error", (err) => finish(false, `TCP error: ${err.message}`));
  });
}
