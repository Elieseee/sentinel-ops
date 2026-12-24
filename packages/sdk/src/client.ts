import type {
  ApiKeyRecord,
  ApiKeyScope,
  AuditLogEntry,
  AuthUser,
  CreateMonitorInput,
  DashboardOverview,
  Incident,
  IncidentEvent,
  IncidentSeverity,
  IncidentStatus,
  MaintenanceWindow,
  ManifestDiffPlan,
  ManifestSpec,
  Monitor,
  MonitorWithStats,
  PostMortemReport,
  PublicStatusSnapshot,
  SloSnapshot,
  StatusPage,
  UpdateMonitorInput,
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookTarget,
} from "@sentinel-ops/shared";
import { SentinelApiError } from "./errors.js";

export interface SentinelClientOptions {
  baseUrl: string;
  token?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  timeoutMs?: number;
}

const RETRY_STATUSES = new Set([429, 502, 503, 504]);

export class SentinelClient {
  private readonly baseUrl: string;
  private token?: string;
  private apiKey?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;

  constructor(options: SentinelClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.timeoutMs = Math.max(500, options.timeoutMs ?? 10_000);
  }

  setToken(token: string | undefined): void {
    this.token = token;
  }

  setApiKey(apiKey: string | undefined): void {
    this.apiKey = apiKey;
  }

  health(): Promise<{ status: string; service: string; version: string; schemaVersion: number }> {
    return this.request("GET", "/api/health");
  }

  async register(email: string, name: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const res = await this.request<{ user: AuthUser; token: string }>("POST", "/api/auth/register", {
      email,
      name,
      password,
    });
    this.token = res.token;
    return res;
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const res = await this.request<{ user: AuthUser; token: string }>("POST", "/api/auth/login", {
      email,
      password,
    });
    this.token = res.token;
    return res;
  }

  me(): Promise<{ user: AuthUser; scopes: ApiKeyScope[] }> {
    return this.request("GET", "/api/auth/me");
  }

  getOverview(): Promise<DashboardOverview> {
    return this.request("GET", "/api/overview");
  }

  listMonitors(): Promise<{ monitors: MonitorWithStats[] }> {
    return this.request("GET", "/api/monitors");
  }

  createMonitor(input: CreateMonitorInput): Promise<{ monitor: Monitor }> {
    return this.request("POST", "/api/monitors", input);
  }

  updateMonitor(id: string, patch: UpdateMonitorInput): Promise<{ monitor: Monitor }> {
    return this.request("PATCH", `/api/monitors/${encodeURIComponent(id)}`, patch);
  }

  deleteMonitor(id: string): Promise<{ ok: boolean }> {
    return this.request("DELETE", `/api/monitors/${encodeURIComponent(id)}`);
  }

  probeMonitor(id: string): Promise<{ check: unknown; incident: Incident | null; resolved: Incident[] }> {
    return this.request("POST", `/api/monitors/${encodeURIComponent(id)}/probe`);
  }

  getMonitorSlo(id: string): Promise<{ slo: SloSnapshot }> {
    return this.request("GET", `/api/monitors/${encodeURIComponent(id)}/slo`);
  }

  planApply(manifest: ManifestSpec, prune = false): Promise<{ dryRun: true; plan: ManifestDiffPlan }> {
    return this.request("POST", "/api/apply", { manifest, prune, dryRun: true });
  }

  applyManifest(
    manifest: ManifestSpec,
    prune = false,
  ): Promise<{ dryRun: false; plan: ManifestDiffPlan; applied: { created: number; updated: number; deleted: number } }> {
    return this.request("POST", "/api/apply", { manifest, prune, dryRun: false });
  }

  listIncidents(filters: { status?: IncidentStatus; severity?: IncidentSeverity } = {}): Promise<{ incidents: Incident[] }> {
    const qs = new URLSearchParams();
    if (filters.status) qs.set("status", filters.status);
    if (filters.severity) qs.set("severity", filters.severity);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request("GET", `/api/incidents${suffix}`);
  }

  getIncident(id: string): Promise<{ incident: Incident; events: IncidentEvent[] }> {
    return this.request("GET", `/api/incidents/${encodeURIComponent(id)}`);
  }

  updateIncident(id: string, status: IncidentStatus, assignedTo?: string): Promise<{ incident: Incident }> {
    return this.request("PATCH", `/api/incidents/${encodeURIComponent(id)}`, { status, assignedTo });
  }

  addIncidentNote(id: string, message: string): Promise<{ event: IncidentEvent }> {
    return this.request("POST", `/api/incidents/${encodeURIComponent(id)}/notes`, { message });
  }

  generatePostMortem(id: string): Promise<{ report: PostMortemReport }> {
    return this.request("POST", `/api/incidents/${encodeURIComponent(id)}/postmortem`);
  }

  listWebhooks(): Promise<{ webhooks: WebhookTarget[] }> {
    return this.request("GET", "/api/webhooks");
  }

  createWebhook(input: { name: string; url: string; secret: string; eventTypes?: string[] }): Promise<{ webhook: WebhookTarget }> {
    return this.request("POST", "/api/webhooks", input);
  }

  deleteWebhook(id: string): Promise<{ ok: boolean }> {
    return this.request("DELETE", `/api/webhooks/${encodeURIComponent(id)}`);
  }

  listDeliveries(status?: WebhookDeliveryStatus): Promise<{ deliveries: WebhookDelivery[] }> {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : "";
    return this.request("GET", `/api/webhooks/deliveries${suffix}`);
  }

  replayDelivery(id: string): Promise<{ delivery: WebhookDelivery }> {
    return this.request("POST", `/api/webhooks/deliveries/${encodeURIComponent(id)}/replay`);
  }

  listMaintenance(): Promise<{ windows: MaintenanceWindow[] }> {
    return this.request("GET", "/api/maintenance");
  }

  createMaintenance(input: {
    name: string;
    monitorIds: string[];
    startsAt: string;
    endsAt: string;
    reason?: string;
  }): Promise<{ window: MaintenanceWindow }> {
    return this.request("POST", "/api/maintenance", input);
  }

  listApiKeys(): Promise<{ keys: ApiKeyRecord[] }> {
    return this.request("GET", "/api/keys");
  }

  createApiKey(name: string, scopes: ApiKeyScope[]): Promise<{ key: ApiKeyRecord; plaintext: string }> {
    return this.request("POST", "/api/keys", { name, scopes });
  }

  revokeApiKey(id: string): Promise<{ ok: boolean }> {
    return this.request("DELETE", `/api/keys/${encodeURIComponent(id)}`);
  }

  listStatusPages(): Promise<{ statusPages: StatusPage[] }> {
    return this.request("GET", "/api/status-pages");
  }

  createStatusPage(input: {
    slug: string;
    title: string;
    description?: string;
    monitorIds?: string[];
    isPublic?: boolean;
  }): Promise<{ statusPage: StatusPage }> {
    return this.request("POST", "/api/status-pages", input);
  }

  getPublicStatus(slug: string): Promise<PublicStatusSnapshot> {
    return this.request("GET", `/api/public/status/${encodeURIComponent(slug)}`);
  }

  listAuditLogs(filters: { action?: string; resource?: string; limit?: number } = {}): Promise<{ entries: AuditLogEntry[] }> {
    const qs = new URLSearchParams();
    if (filters.action) qs.set("action", filters.action);
    if (filters.resource) qs.set("resource", filters.resource);
    if (filters.limit) qs.set("limit", String(filters.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request("GET", `/api/audit${suffix}`);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.apiKey) headers["X-API-Key"] = this.apiKey;
    else if (this.token) headers.Authorization = `Bearer ${this.token}`;

    const isIdempotent = method === "GET" || method === "HEAD" || method === "DELETE";
    const attempts = isIdempotent ? this.maxRetries + 1 : 1;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timer);
        const rawText = await res.text();
        const data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};

        if (!res.ok) {
          if (RETRY_STATUSES.has(res.status) && attempt < attempts) {
            await delay(100 * Math.pow(2, attempt - 1));
            continue;
          }
          throw new SentinelApiError(
            res.status,
            typeof data.error === "string" ? data.error : `HTTP ${res.status}`,
            typeof data.requestId === "string" ? data.requestId : undefined,
            data.details,
          );
        }
        return data as T;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof SentinelApiError) throw err;
        if (attempt < attempts) {
          await delay(100 * Math.pow(2, attempt - 1));
          continue;
        }
        throw err;
      }
    }
    throw new SentinelApiError(500, "Request failed after retries.");
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
