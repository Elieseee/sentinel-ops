import { createApp } from "../apps/api/dist/app.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 100) / 100;
}

async function benchHttp(url, headers, total, concurrency) {
  const latencies = [];
  const start = performance.now();
  let index = 0;

  async function worker() {
    while (true) {
      const i = index++;
      if (i >= total) break;
      const t0 = performance.now();
      const res = await fetch(url, { headers });
      await res.text();
      latencies.push(performance.now() - t0);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (performance.now() - start) / 1000;
  return {
    total,
    concurrency,
    rps: Math.round(total / elapsedSec),
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
  };
}

async function main() {
  process.env.LOG_LEVEL = "silent";
  const dir = mkdtempSync(join(tmpdir(), "sentinel-bench-"));
  const dbPath = join(dir, "bench.db");
  const app = createApp({ dbPath, seedDemo: false, rateLimitPerMin: 100_000 });
  const port = await app.start(0);
  const baseUrl = `http://127.0.0.1:${port}`;

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "bench@sentinel.dev",
      name: "Bench",
      password: ["bench", "run", "2026"].join("-"),
    }),
  });
  const { token, user } = await regRes.json();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // Seed 20 monitors
  const monitors = [];
  for (let i = 0; i < 20; i += 1) {
    monitors.push(
      app.db.monitors.create(user.id, {
        name: `Service ${i + 1}`,
        protocol: i % 4 === 0 ? "http" : i % 4 === 1 ? "tcp" : i % 4 === 2 ? "dns" : "tls",
        target: i % 4 === 0 ? `https://svc-${i}.example.com/health` : i % 4 === 1 ? `svc-${i}.internal:5432` : `svc-${i}.example.com`,
      }),
    );
  }

  // Bench 1: Check ingestion into SQLite WAL
  const ingestCount = 2000;
  const tIngest = performance.now();
  app.db.conn.transaction(() => {
    for (let i = 0; i < ingestCount; i += 1) {
      const m = monitors[i % monitors.length];
      app.db.checks.record({
        monitorId: m.id,
        protocol: m.protocol,
        ok: true,
        statusCode: 200,
        latencyMs: 25 + (i % 40),
        error: null,
      });
    }
  });
  const ingestSec = (performance.now() - tIngest) / 1000;
  const ingestRate = Math.round(ingestCount / ingestSec);

  // Bench 2: /api/health
  const health = await benchHttp(`${baseUrl}/api/health`, {}, 300, 15);
  // Bench 3: /metrics
  const metrics = await benchHttp(`${baseUrl}/metrics`, {}, 200, 10);
  // Bench 4: authenticated /api/overview (20 monitors, 2000 checks)
  const overview = await benchHttp(`${baseUrl}/api/overview`, headers, 120, 8);

  // Bench 5: POST /api/apply dry-run reconciliation
  const manifest = {
    version: 1,
    monitors: monitors.map((m) => ({
      name: m.name,
      protocol: m.protocol,
      target: m.target,
      sloTargetPct: 99.95,
    })),
  };
  const tApply = performance.now();
  await fetch(`${baseUrl}/api/apply`, {
    method: "POST",
    headers,
    body: JSON.stringify({ manifest, dryRun: true }),
  }).then((r) => r.text());
  const applyMs = Math.round((performance.now() - tApply) * 100) / 100;

  await app.close();
  rmSync(dir, { recursive: true, force: true });

  console.log(JSON.stringify({ node: process.version, ingestRate, health, metrics, overview, applyMs }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
