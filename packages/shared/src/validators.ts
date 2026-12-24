import type {
  CreateMonitorInput,
  ManifestSpec,
  MonitorAssertion,
  MonitorProtocol,
} from "./types.js";

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: string[] };

const PROTOCOLS = new Set<MonitorProtocol>(["http", "tcp", "dns", "tls"]);
const ASSERTION_TYPES = new Set<MonitorAssertion["type"]>([
  "status",
  "body_contains",
  "body_regex",
  "header_equals",
  "json_path",
  "latency_lt",
  "tls_days_gt",
  "dns_contains",
]);

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isValidTcpTarget(raw: string): boolean {
  const parts = raw.split(":");
  if (parts.length !== 2) return false;
  const host = parts[0].trim();
  const port = Number(parts[1]);
  return host.length > 0 && Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function isValidHost(raw: string): boolean {
  const host = raw.split(":")[0].trim();
  return host.length > 0 && /^[a-zA-Z0-9.-]+$/.test(host);
}

export function isValidSlug(raw: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(raw);
}

function validateTarget(protocol: MonitorProtocol, target: string): string | null {
  if (protocol === "http" && !isValidHttpUrl(target)) {
    return "HTTP monitor requires a valid http(s) URL.";
  }
  if (protocol === "tcp" && !isValidTcpTarget(target)) {
    return "TCP monitor target must use host:port format.";
  }
  if ((protocol === "dns" || protocol === "tls") && !isValidHost(target)) {
    return `${protocol.toUpperCase()} monitor requires a valid hostname.`;
  }
  return null;
}

function validateAssertions(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return ["assertions must be an array."];
  const errors: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== "object" || !ASSERTION_TYPES.has(item.type as MonitorAssertion["type"])) {
      errors.push(`assertions[${i}] has invalid type.`);
    } else if (item.expected === undefined || item.expected === null) {
      errors.push(`assertions[${i}] requires an expected value.`);
    }
  }
  return errors;
}

export function validateMonitorInput(raw: Record<string, unknown>): ValidationResult<CreateMonitorInput> {
  const errors: string[] = [];
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const protocol = (typeof raw.protocol === "string" ? raw.protocol : "http") as MonitorProtocol;
  const targetRaw =
    typeof raw.target === "string"
      ? raw.target.trim()
      : typeof raw.url === "string"
        ? raw.url.trim()
        : "";

  if (!name) errors.push("Monitor name is required.");
  if (!PROTOCOLS.has(protocol)) {
    errors.push(`Unsupported protocol '${protocol}'.`);
  } else {
    const targetErr = validateTarget(protocol, targetRaw);
    if (targetErr) errors.push(targetErr);
  }
  errors.push(...validateAssertions(raw.assertions));

  if (errors.length > 0) return { ok: false, errors };

  const intervalSec = clampInt(raw.intervalSec, 30, 10, 3600);
  const timeoutMs = clampInt(raw.timeoutMs, 5000, 500, 30000);
  const expectedStatus = clampInt(raw.expectedStatus, 200, 100, 599);
  const failureThreshold = clampInt(raw.failureThreshold, 1, 1, 10);
  const recoveryThreshold = clampInt(raw.recoveryThreshold, 1, 1, 10);
  const sloTargetPct = clampNum(raw.sloTargetPct, 99.9, 50, 99.99);

  return {
    ok: true,
    data: {
      name,
      protocol,
      url: targetRaw,
      target: targetRaw,
      method: raw.method === "HEAD" ? "HEAD" : "GET",
      headers: normalizeHeaders(raw.headers),
      intervalSec,
      timeoutMs,
      expectedStatus,
      expectedBody: typeof raw.expectedBody === "string" ? raw.expectedBody : null,
      assertions: Array.isArray(raw.assertions) ? (raw.assertions as MonitorAssertion[]) : [],
      failureThreshold,
      recoveryThreshold,
      sloTargetPct,
      tags: normalizeTags(raw.tags),
      region: typeof raw.region === "string" && raw.region.trim() ? raw.region.trim() : "eu-west-1",
    },
  };
}

export function validateWebhookInput(
  raw: Record<string, unknown>,
): ValidationResult<{ name: string; url: string; secret: string; eventTypes: string[] }> {
  const errors: string[] = [];
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  const secret = typeof raw.secret === "string" ? raw.secret : "";
  if (!name) errors.push("Webhook name is required.");
  if (!isValidHttpUrl(url)) errors.push("Webhook URL must be http(s).");
  if (secret.length < 8) errors.push("Webhook signing secret must be at least 8 characters.");
  if (errors.length > 0) return { ok: false, errors };
  const eventTypes =
    Array.isArray(raw.eventTypes) && raw.eventTypes.length > 0
      ? raw.eventTypes.filter((e): e is string => typeof e === "string" && e.trim().length > 0)
      : ["incident.opened", "incident.resolved", "incident.escalated"];
  return { ok: true, data: { name, url, secret, eventTypes } };
}

export function validateMaintenanceInput(
  raw: Record<string, unknown>,
): ValidationResult<{
  name: string;
  monitorIds: string[];
  startsAt: string;
  endsAt: string;
  reason: string;
}> {
  const errors: string[] = [];
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const startsAt = typeof raw.startsAt === "string" ? raw.startsAt : "";
  const endsAt = typeof raw.endsAt === "string" ? raw.endsAt : "";
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!name) errors.push("Maintenance window name is required.");
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    errors.push("Maintenance window requires valid ISO startsAt < endsAt.");
  }
  if (errors.length > 0) return { ok: false, errors };
  const monitorIds = Array.isArray(raw.monitorIds)
    ? raw.monitorIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const reason = typeof raw.reason === "string" ? raw.reason.trim() : "Scheduled maintenance";
  return { ok: true, data: { name, monitorIds, startsAt, endsAt, reason } };
}

export function validateStatusPageInput(
  raw: Record<string, unknown>,
): ValidationResult<{
  slug: string;
  title: string;
  description: string;
  monitorIds: string[];
  isPublic: boolean;
}> {
  const errors: string[] = [];
  const slug = typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!isValidSlug(slug)) errors.push("Slug must be 3-50 lowercase alphanumeric/hyphen chars.");
  if (!title) errors.push("Status page title is required.");
  if (errors.length > 0) return { ok: false, errors };
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const monitorIds = Array.isArray(raw.monitorIds)
    ? raw.monitorIds.filter((id): id is string => typeof id === "string")
    : [];
  const isPublic = raw.isPublic !== false;
  return { ok: true, data: { slug, title, description, monitorIds, isPublic } };
}

export function validateManifest(raw: unknown): ValidationResult<ManifestSpec> {
  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["Manifest must be an object."] };
  }
  const obj = raw as Record<string, unknown>;
  const version = Number(obj.version ?? 1);
  if (!Array.isArray(obj.monitors)) {
    return { ok: false, errors: ["Manifest requires a 'monitors' array."] };
  }
  const errors: string[] = [];
  const monitors: ManifestSpec["monitors"] = [];
  const seen = new Set<string>();
  for (let i = 0; i < obj.monitors.length; i += 1) {
    const item = obj.monitors[i] as Record<string, unknown>;
    const check = validateMonitorInput(item);
    if (!check.ok) {
      errors.push(...check.errors.map((e) => `monitors[${i}]: ${e}`));
      continue;
    }
    if (seen.has(check.data.name)) {
      errors.push(`monitors[${i}]: duplicate monitor name '${check.data.name}'.`);
      continue;
    }
    seen.add(check.data.name);
    monitors.push({
      name: check.data.name,
      protocol: check.data.protocol ?? "http",
      target: check.data.target ?? check.data.url ?? "",
      method: check.data.method,
      intervalSec: check.data.intervalSec,
      timeoutMs: check.data.timeoutMs,
      expectedStatus: check.data.expectedStatus,
      expectedBody: check.data.expectedBody,
      failureThreshold: check.data.failureThreshold,
      recoveryThreshold: check.data.recoveryThreshold,
      sloTargetPct: check.data.sloTargetPct,
      tags: check.data.tags,
      region: check.data.region,
      assertions: check.data.assertions,
    });
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: { version, monitors } };
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeHeaders(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && k.trim()) result[k.trim()] = v;
  }
  return result;
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim()))];
}
