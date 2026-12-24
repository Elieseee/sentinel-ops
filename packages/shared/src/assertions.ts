import type { AssertionResult, MonitorAssertion } from "./types.js";

export interface AssertionContext {
  statusCode: number | null;
  body: string;
  headers: Record<string, string>;
  latencyMs: number;
  tlsDaysRemaining: number | null;
  dnsRecords: string[];
}

export function extractJsonPath(input: string, pathExpr: string): unknown {
  if (!pathExpr.trim()) return undefined;
  let current: unknown = JSON.parse(input);
  const segments = pathExpr
    .replace(/^\$\.?/, "")
    .split(".")
    .filter((s) => s.length > 0);

  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
      current = current[idx];
    } else if (typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function getHeaderValue(headers: Record<string, string>, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

function evalStatus(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const expected = Number(a.expected);
  const passed = ctx.statusCode === expected;
  return {
    assertion: a,
    passed,
    actual: ctx.statusCode,
    message: passed ? `Status ${ctx.statusCode}` : `Expected HTTP ${expected}, got ${ctx.statusCode}`,
  };
}

function evalBodyContains(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const needle = String(a.expected);
  const passed = ctx.body.includes(needle);
  return {
    assertion: a,
    passed,
    actual: passed ? needle : null,
    message: passed ? `Body contains '${needle}'` : `Body missing '${needle}'`,
  };
}

function evalBodyRegex(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const pattern = String(a.expected);
  if (pattern.length > 200) {
    return { assertion: a, passed: false, actual: null, message: "Regex pattern exceeds 200 chars" };
  }
  try {
    const sample = ctx.body.length > 65536 ? ctx.body.slice(0, 65536) : ctx.body;
    const re = new RegExp(pattern);
    const passed = re.test(sample);
    return {
      assertion: a,
      passed,
      actual: passed,
      message: passed ? `Body matched /${pattern}/` : `Body did not match /${pattern}/`,
    };
  } catch {
    return { assertion: a, passed: false, actual: null, message: `Invalid regex: ${pattern}` };
  }
}

function evalHeaderEquals(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const name = a.target ?? "";
  const actual = getHeaderValue(ctx.headers, name);
  const expected = String(a.expected);
  const passed = actual !== null && actual.toLowerCase() === expected.toLowerCase();
  return {
    assertion: a,
    passed,
    actual,
    message: passed ? `Header ${name} matched` : `Header ${name} expected '${expected}', got '${actual}'`,
  };
}

function evalJsonPath(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const pathExpr = a.target ?? "";
  try {
    const value = extractJsonPath(ctx.body, pathExpr);
    const actual = value === undefined || value === null ? null : String(value);
    const passed = actual === String(a.expected);
    return {
      assertion: a,
      passed,
      actual,
      message: passed ? `JSON ${pathExpr} == ${a.expected}` : `JSON ${pathExpr} expected '${a.expected}', got '${actual}'`,
    };
  } catch {
    return { assertion: a, passed: false, actual: null, message: `Invalid JSON body for '${pathExpr}'` };
  }
}

function evalLatencyLt(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const maxMs = Number(a.expected);
  const passed = ctx.latencyMs < maxMs;
  return {
    assertion: a,
    passed,
    actual: ctx.latencyMs,
    message: passed ? `Latency ${ctx.latencyMs}ms < ${maxMs}ms` : `Latency ${ctx.latencyMs}ms exceeded ${maxMs}ms`,
  };
}

function evalTlsDaysGt(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const minDays = Number(a.expected);
  const passed = ctx.tlsDaysRemaining !== null && ctx.tlsDaysRemaining > minDays;
  return {
    assertion: a,
    passed,
    actual: ctx.tlsDaysRemaining,
    message: passed
      ? `TLS cert valid for ${ctx.tlsDaysRemaining}d`
      : `TLS cert days (${ctx.tlsDaysRemaining ?? "unknown"}) <= ${minDays}d`,
  };
}

function evalDnsContains(a: MonitorAssertion, ctx: AssertionContext): AssertionResult {
  const expected = String(a.expected).toLowerCase();
  const passed = ctx.dnsRecords.some((r) => r.toLowerCase().includes(expected));
  return {
    assertion: a,
    passed,
    actual: ctx.dnsRecords.join(", ") || null,
    message: passed ? `DNS matched '${a.expected}'` : `DNS records missing '${a.expected}'`,
  };
}

const EVALUATORS: Record<
  MonitorAssertion["type"],
  (a: MonitorAssertion, ctx: AssertionContext) => AssertionResult
> = {
  status: evalStatus,
  body_contains: evalBodyContains,
  body_regex: evalBodyRegex,
  header_equals: evalHeaderEquals,
  json_path: evalJsonPath,
  latency_lt: evalLatencyLt,
  tls_days_gt: evalTlsDaysGt,
  dns_contains: evalDnsContains,
};

export function evaluateAssertions(
  assertions: readonly MonitorAssertion[],
  ctx: AssertionContext,
): AssertionResult[] {
  return assertions.map((a) => EVALUATORS[a.type](a, ctx));
}
