import { describe, expect, it, vi } from "vitest";
import { Logger } from "../apps/api/src/observability/logger.js";
import { MetricsRegistry } from "../apps/api/src/observability/metrics.js";

describe("observability: MetricsRegistry & Logger", () => {
  it("renders valid Prometheus counters, escaped labels, and histogram buckets", () => {
    const reg = new MetricsRegistry();
    reg.recordHttpRequest("GET", "/api/health", 200, 12.5);
    reg.recordHttpRequest("GET", "/api/health", 200, 180);
    reg.recordProbe("http", true, 42);
    reg.recordProbe("tcp", false, 900);
    reg.incrementCounter("sentinel_custom", { note: 'quoted "val"' }, 3);

    const text = reg.renderPrometheus();
    expect(text).toContain("sentinel_uptime_seconds");
    expect(text).toContain('sentinel_http_requests_total{method="GET",route="/api/health",status="200"} 2');
    expect(text).toContain('sentinel_probes_total{protocol="http",result="ok"} 1');
    expect(text).toContain('sentinel_probes_total{protocol="tcp",result="fail"} 1');
    expect(text).toContain('sentinel_custom{note="quoted \\"val\\""} 3');
    expect(text).toContain('sentinel_http_request_duration_ms_bucket{le="+Inf"} 2');
    expect(text).toContain("sentinel_probe_latency_ms_count 2");
  });

  it("filters log output according to configured level", () => {
    const spyOut = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const spyErr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const silent = new Logger("silent");
    silent.info("ignored");
    silent.error("ignored");
    expect(spyOut).not.toHaveBeenCalled();
    expect(spyErr).not.toHaveBeenCalled();

    const warnOnly = new Logger("warn");
    warnOnly.info("skipped");
    warnOnly.warn("kept", { code: 1 });
    warnOnly.error("err_kept");
    expect(spyOut).toHaveBeenCalledTimes(1);
    expect(spyErr).toHaveBeenCalledTimes(1);

    spyOut.mockRestore();
    spyErr.mockRestore();
  });
});
