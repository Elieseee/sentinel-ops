export type MonitorStatus = "up" | "degraded" | "down" | "paused";

export type IncidentStatus = "open" | "acknowledged" | "resolved";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface Monitor {
  id: string;
  userId: string;
  name: string;
  url: string;
  method: "GET" | "HEAD";
  intervalSec: number;
  timeoutMs: number;
  expectedStatus: number;
  expectedBody: string | null;
  enabled: boolean;
  createdAt: string;
}

export interface CreateMonitorInput {
  name: string;
  url: string;
  method?: "GET" | "HEAD";
  intervalSec?: number;
  timeoutMs?: number;
  expectedStatus?: number;
  expectedBody?: string | null;
}

export interface CheckRecord {
  id: string;
  monitorId: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  error: string | null;
  checkedAt: string;
}

export interface MonitorWithStats extends Monitor {
  status: MonitorStatus;
  uptimePct: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  lastCheck: CheckRecord | null;
  recentChecks: CheckRecord[];
}

export interface Incident {
  id: string;
  monitorId: string;
  monitorName: string;
  userId: string;
  status: IncidentStatus;
  title: string;
  error: string;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface WebhookTarget {
  id: string;
  userId: string;
  name: string;
  url: string;
  secretPreview: string;
  enabled: boolean;
  createdAt: string;
}

export interface DashboardOverview {
  globalUptimePct: number;
  totalMonitors: number;
  upCount: number;
  degradedCount: number;
  downCount: number;
  pausedCount: number;
  avgP95LatencyMs: number;
  openIncidents: number;
  mttrMs: number;
  monitors: MonitorWithStats[];
  recentIncidents: Incident[];
}

export interface SseEvent {
  type: "check" | "incident" | "monitor" | "ping";
  payload: unknown;
  timestamp: string;
}
