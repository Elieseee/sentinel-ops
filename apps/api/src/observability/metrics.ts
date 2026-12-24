const LATENCY_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

function labelKey(name: string, labels: Record<string, string>): string {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return name;
  const serialized = entries.map(([k, v]) => `${k}="${v.replace(/"/g, '\\"')}"`).join(",");
  return `${name}{${serialized}}`;
}

export class MetricsRegistry {
  private readonly counters = new Map<string, number>();
  private readonly histBuckets = new Map<string, number[]>();
  private readonly histSum = new Map<string, number>();
  private readonly histCount = new Map<string, number>();
  private readonly startTimeMs = Date.now();

  incrementCounter(name: string, labels: Record<string, string> = {}, delta = 1): void {
    const key = labelKey(name, labels);
    this.counters.set(key, (this.counters.get(key) ?? 0) + delta);
  }

  recordHttpRequest(method: string, route: string, status: number, durationMs: number): void {
    this.incrementCounter("sentinel_http_requests_total", {
      method,
      route,
      status: String(status),
    });
    this.observeHistogram("sentinel_http_request_duration_ms", durationMs);
  }

  recordProbe(protocol: string, ok: boolean, latencyMs: number): void {
    this.incrementCounter("sentinel_probes_total", {
      protocol,
      result: ok ? "ok" : "fail",
    });
    this.observeHistogram("sentinel_probe_latency_ms", latencyMs);
  }

  observeHistogram(name: string, value: number): void {
    const buckets = this.histBuckets.get(name) ?? LATENCY_BUCKETS_MS.map(() => 0);
    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
      if (value <= LATENCY_BUCKETS_MS[i]) buckets[i] += 1;
    }
    this.histBuckets.set(name, buckets);
    this.histSum.set(name, (this.histSum.get(name) ?? 0) + value);
    this.histCount.set(name, (this.histCount.get(name) ?? 0) + 1);
  }

  renderPrometheus(): string {
    const lines: string[] = [
      "# HELP sentinel_uptime_seconds Process uptime in seconds.",
      "# TYPE sentinel_uptime_seconds gauge",
      `sentinel_uptime_seconds ${((Date.now() - this.startTimeMs) / 1000).toFixed(2)}`,
    ];

    const counterEntries = [...this.counters.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (counterEntries.length > 0) {
      lines.push("# TYPE sentinel_http_requests_total counter");
      for (const [k, v] of counterEntries) {
        lines.push(`${k} ${v}`);
      }
    }

    for (const [name, buckets] of this.histBuckets.entries()) {
      lines.push(`# TYPE ${name} histogram`);
      for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
        lines.push(`${name}_bucket{le="${LATENCY_BUCKETS_MS[i]}"} ${buckets[i]}`);
      }
      const count = this.histCount.get(name) ?? 0;
      const sum = this.histSum.get(name) ?? 0;
      lines.push(`${name}_bucket{le="+Inf"} ${count}`);
      lines.push(`${name}_sum ${Math.round(sum * 100) / 100}`);
      lines.push(`${name}_count ${count}`);
    }

    return lines.join("\n") + "\n";
  }
}
