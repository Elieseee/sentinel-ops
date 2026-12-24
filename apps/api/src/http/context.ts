import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiKeyScope } from "@sentinel-ops/shared";
import type { AppConfig } from "../config.js";
import type { SentinelDb } from "../db/index.js";
import type { Logger } from "../observability/logger.js";
import type { MetricsRegistry } from "../observability/metrics.js";
import type { AuthPrincipal } from "../security/rbac.js";
import type { SseBroker } from "../sse.js";
import type { WebhookWorker } from "../workers/webhookWorker.js";

const MAX_BODY_BYTES = 512 * 1024;

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface AppDeps {
  config: AppConfig;
  db: SentinelDb;
  sse: SseBroker;
  metrics: MetricsRegistry;
  logger: Logger;
  webhookWorker: WebhookWorker;
}

export interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  method: string;
  params: Record<string, string>;
  requestId: string;
  principal: AuthPrincipal | null;
  deps: AppDeps;
}

export interface RouteDef {
  method: string;
  pattern: string;
  auth: boolean;
  scope?: ApiKeyScope;
  handler: (ctx: RequestContext) => Promise<void> | void;
}

export function securityHeaders(corsOrigin: string, requestId: string): Record<string, string> {
  return {
    "X-Request-Id": requestId,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
  };
}

export function sendJson(ctx: RequestContext, status: number, body: unknown): void {
  if (ctx.res.headersSent) return;
  ctx.res.writeHead(status, {
    ...securityHeaders(ctx.deps.config.corsOrigin, ctx.requestId),
    "Content-Type": "application/json; charset=utf-8",
  });
  ctx.res.end(JSON.stringify(body));
}

export function sendText(ctx: RequestContext, status: number, contentType: string, body: string): void {
  if (ctx.res.headersSent) return;
  ctx.res.writeHead(status, {
    ...securityHeaders(ctx.deps.config.corsOrigin, ctx.requestId),
    "Content-Type": contentType,
  });
  ctx.res.end(body);
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new HttpError(413, "Request body exceeds 512 KB limit.");
    chunks.push(buf);
  }
  if (total === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new HttpError(400, "Request body must be a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Invalid JSON payload.");
  }
}

export function requirePrincipal(ctx: RequestContext): AuthPrincipal {
  if (!ctx.principal) throw new HttpError(401, "Authentication required.");
  return ctx.principal;
}
