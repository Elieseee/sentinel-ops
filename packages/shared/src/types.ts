export type UserRole = "owner" | "admin" | "responder" | "viewer";

export type ApiKeyScope =
  | "monitors:read"
  | "monitors:write"
  | "incidents:read"
  | "incidents:write"
  | "webhooks:read"
  | "webhooks:write"
  | "keys:manage"
  | "audit:read"
  | "statuspage:write";

export const ALL_API_KEY_SCOPES: readonly ApiKeyScope[] = [
  "monitors:read",
  "monitors:write",
  "incidents:read",
  "incidents:write",
  "webhooks:read",
  "webhooks:write",
  "keys:manage",
  "audit:read",
  "statuspage:write",
] as const;

export type MonitorProtocol = "http" | "tcp" | "dns" | "tls";

export type MonitorStatus = "up" | "degraded" | "down" | "paused" | "maintenance";

export type IncidentStatus = "open" | "acknowledged" | "resolved";

export type IncidentSeverity = "sev1" | "sev2" | "sev3";

export type WebhookDeliveryStatus = "pending" | "delivered" | "retrying" | "dead_letter";

export type SloStatus = "healthy" | "warning" | "exhausted";

export type AssertionType =
  | "status"
  | "body_contains"
  | "body_regex"
  | "header_equals"
  | "json_path"
  | "latency_lt"
  | "tls_days_gt"
  | "dns_contains";

export interface MonitorAssertion {
  type: AssertionType;
  target?: string;
  expected: string | number | boolean;
}

export interface AssertionResult {
  assertion: MonitorAssertion;
  passed: boolean;
  actual: string | number | boolean | null;
  message: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface Monitor {
  id: string;
  userId: string;
  name: string;
  protocol: MonitorProtocol;
  url: string;
  target: string;
  method: "GET" | "HEAD";
  headers: Record<string, string>;
  intervalSec: number;
  timeoutMs: number;
  expectedStatus: number;
  expectedBody: string | null;
  assertions: MonitorAssertion[];
  failureThreshold: number;
  recoveryThreshold: number;
  sloTargetPct: number;
  tags: string[];
  region: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonitorInput {
  name: string;
  url?: string;
  protocol?: MonitorProtocol;
  target?: string;
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  intervalSec?: number;
  timeoutMs?: number;
  expectedStatus?: number;
  expectedBody?: string | null;
  assertions?: MonitorAssertion[];
  failureThreshold?: number;
  recoveryThreshold?: number;
  sloTargetPct?: number;
  tags?: string[];
  region?: string;
}

export type UpdateMonitorInput = Partial<CreateMonitorInput & { enabled: boolean }>;

export interface CheckRecord {
  id: string;
  monitorId: string;
  protocol: MonitorProtocol;
  region: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  tlsDaysRemaining: number | null;
  assertionResults: AssertionResult[];
  suppressedByMaintenance: boolean;
  error: string | null;
  checkedAt: string;
}

export interface SloSnapshot {
  targetPct: number;
  currentPct: number;
  windowMinutes: number;
  totalChecks: number;
  failedChecks: number;
  errorBudgetTotal: number;
  errorBudgetConsumed: number;
  errorBudgetRemainingPct: number;
  burnRate: number;
  status: SloStatus;
}

export interface DailyUptimeBucket {
  date: string;
  uptimePct: number;
  totalChecks: number;
  failedChecks: number;
}

export interface MonitorWithStats extends Monitor {
  status: MonitorStatus;
  uptimePct: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  consecutiveFailures: number;
  slo: SloSnapshot;
  lastCheck: CheckRecord | null;
  recentChecks: CheckRecord[];
}

export interface IncidentEvent {
  id: string;
  incidentId: string;
  kind: "opened" | "acknowledged" | "resolved" | "note" | "escalated" | "postmortem";
  actor: string;
  message: string;
  createdAt: string;
}

export interface Incident {
  id: string;
  monitorId: string;
  monitorName: string;
  userId: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  title: string;
  error: string;
  assignedTo: string | null;
  escalationLevel: number;
  rootCause: string | null;
  impactSummary: string | null;
  postmortemMd: string | null;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface PostMortemReport {
  incidentId: string;
  title: string;
  severity: IncidentSeverity;
  durationMinutes: number;
  rootCause: string;
  impactSummary: string;
  timeline: Array<{ timestamp: string; event: string; actor: string }>;
  actionItems: string[];
  markdown: string;
  generatedAt: string;
}

export interface WebhookTarget {
  id: string;
  userId: string;
  name: string;
  url: string;
  secretPreview: string;
  eventTypes: string[];
  enabled: boolean;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  webhookName: string;
  userId: string;
  event: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  payload: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceWindow {
  id: string;
  userId: string;
  name: string;
  monitorIds: string[];
  startsAt: string;
  endsAt: string;
  reason: string;
  createdAt: string;
}

export interface EscalationStep {
  delayMinutes: number;
  target: string;
  channel: "webhook" | "oncall" | "email";
}

export interface EscalationPolicy {
  id: string;
  userId: string;
  name: string;
  steps: EscalationStep[];
  isDefault: boolean;
  createdAt: string;
}

export interface StatusPage {
  id: string;
  userId: string;
  slug: string;
  title: string;
  description: string;
  monitorIds: string[];
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStatusComponent {
  id: string;
  name: string;
  protocol: MonitorProtocol;
  status: MonitorStatus;
  uptimePct: number;
  p95LatencyMs: number;
  dailyBuckets: DailyUptimeBucket[];
}

export interface PublicStatusSnapshot {
  slug: string;
  title: string;
  description: string;
  overallStatus: "operational" | "degraded" | "outage";
  updatedAt: string;
  components: PublicStatusComponent[];
  activeMaintenances: Array<{ name: string; reason: string; startsAt: string; endsAt: string }>;
  recentIncidents: Array<{
    id: string;
    title: string;
    status: IncidentStatus;
    severity: IncidentSeverity;
    startedAt: string;
    resolvedAt: string | null;
  }>;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  actor: string;
  action: string;
  resource: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ManifestMonitorSpec {
  name: string;
  protocol: MonitorProtocol;
  target: string;
  method?: "GET" | "HEAD";
  intervalSec?: number;
  timeoutMs?: number;
  expectedStatus?: number;
  expectedBody?: string | null;
  failureThreshold?: number;
  recoveryThreshold?: number;
  sloTargetPct?: number;
  tags?: string[];
  region?: string;
  assertions?: MonitorAssertion[];
}

export interface ManifestSpec {
  version: number;
  monitors: ManifestMonitorSpec[];
}

export interface ManifestDiffPlan {
  create: ManifestMonitorSpec[];
  update: Array<{ id: string; name: string; changes: string[]; spec: ManifestMonitorSpec }>;
  delete: Array<{ id: string; name: string }>;
  unchanged: string[];
}

export interface DashboardOverview {
  globalUptimePct: number;
  globalSloHealthy: number;
  totalMonitors: number;
  upCount: number;
  degradedCount: number;
  downCount: number;
  pausedCount: number;
  maintenanceCount: number;
  avgP95LatencyMs: number;
  avgP99LatencyMs: number;
  openIncidents: number;
  mttrMs: number;
  webhookDeliveryRatePct: number;
  deadLetterCount: number;
  monitors: MonitorWithStats[];
  recentIncidents: Incident[];
}

export interface SseEvent {
  type: "check" | "incident" | "monitor" | "webhook" | "maintenance" | "ping";
  payload: unknown;
  timestamp: string;
}
