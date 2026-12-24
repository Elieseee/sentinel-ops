import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve } from "node:path";
import { hashApiKey } from "../security/apiKeys.js";
import { verifyJwt } from "../security/auth.js";
import { TokenBucketLimiter } from "../security/rateLimiter.js";
import { hasScope, scopesForRole, type AuthPrincipal } from "../security/rbac.js";
import {
  HttpError,
  securityHeaders,
  sendJson,
  type AppDeps,
  type RequestContext,
  type RouteDef,
} from "./context.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

interface CompiledRoute {
  def: RouteDef;
  regex: RegExp;
  keys: string[];
}

function compileRoute(def: RouteDef): CompiledRoute {
  const keys: string[] = [];
  const escaped = def.pattern
    .split("/")
    .map((seg) => {
      if (seg.startsWith(":")) {
        keys.push(seg.slice(1));
        return "([^/]+)";
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { def, regex: new RegExp(`^${escaped}$`), keys };
}

function resolvePrincipal(req: IncomingMessage, deps: AppDeps): AuthPrincipal | null {
  const apiKeyHeader = req.headers["x-api-key"];
  if (typeof apiKeyHeader === "string" && apiKeyHeader.trim().length > 0) {
    const found = deps.db.apiKeys.findActiveByHash(hashApiKey(apiKeyHeader.trim()));
    if (!found) return null;
    deps.db.apiKeys.touchLastUsed(found.key.id);
    return {
      userId: found.user.id,
      email: found.user.email,
      name: found.user.name,
      role: found.user.role,
      scopes: new Set(found.key.scopes),
      authType: "api_key",
    };
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const claims = verifyJwt(authHeader.slice(7).trim(), deps.config.jwtSecret);
  if (!claims) return null;
  if (claims.jti && deps.db.users.isTokenRevoked(claims.jti)) return null;

  return {
    userId: claims.sub,
    email: claims.email,
    name: claims.name,
    role: claims.role,
    scopes: scopesForRole(claims.role),
    authType: "jwt",
    tokenJti: claims.jti,
  };
}

function serveStatic(staticDir: string, pathname: string, res: ServerResponse): boolean {
  const base = resolve(staticDir);
  const candidate = resolve(base, pathname === "/" ? "index.html" : pathname.slice(1));
  if (!candidate.startsWith(base)) return false;
  const target =
    existsSync(candidate) && statSync(candidate).isFile() ? candidate : join(base, "index.html");
  if (!existsSync(target)) return false;
  res.writeHead(200, {
    "Content-Type": MIME[extname(target)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(readFileSync(target));
  return true;
}

export class HttpRouter {
  private readonly compiled: CompiledRoute[];
  private readonly limiter: TokenBucketLimiter;

  constructor(
    routes: readonly RouteDef[],
    private readonly deps: AppDeps,
  ) {
    this.compiled = routes.map(compileRoute);
    this.limiter = new TokenBucketLimiter({ capacity: deps.config.rateLimitPerMin, windowMs: 60_000 });
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = performance.now();
    const requestId = (typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"]) || randomUUID();
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const ctx: RequestContext = {
      req,
      res,
      url,
      method,
      params: {},
      requestId,
      principal: null,
      deps: this.deps,
    };

    if (method === "OPTIONS") {
      res.writeHead(204, securityHeaders(this.deps.config.corsOrigin, requestId));
      res.end();
      return;
    }

    const match = this.findRoute(method, url.pathname);
    if (!match) {
      if (!url.pathname.startsWith("/api/") && this.deps.config.staticDir) {
        if (serveStatic(this.deps.config.staticDir, url.pathname, res)) return;
      }
      sendJson(ctx, 404, { error: "Endpoint not found.", requestId });
      return;
    }

    try {
      this.enforceRateLimit(ctx);
      if (match.route.def.auth) {
        ctx.principal = resolvePrincipal(req, this.deps);
        if (!ctx.principal) throw new HttpError(401, "Authentication required.");
        if (match.route.def.scope && !hasScope(ctx.principal, match.route.def.scope)) {
          throw new HttpError(403, `Missing required scope '${match.route.def.scope}'.`);
        }
      }
      ctx.params = match.params;
      await match.route.def.handler(ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(ctx, err.status, { error: err.message, details: err.details, requestId });
      } else {
        const msg = err instanceof Error ? err.message : "Internal server error";
        this.deps.logger.error("unhandled_request_error", { requestId, path: url.pathname, error: msg });
        sendJson(ctx, 500, { error: msg, requestId });
      }
    } finally {
      const durationMs = Math.max(0.1, performance.now() - started);
      this.deps.metrics.recordHttpRequest(method, match.route.def.pattern, res.statusCode, durationMs);
    }
  }

  private findRoute(method: string, pathname: string): { route: CompiledRoute; params: Record<string, string> } | null {
    for (const route of this.compiled) {
      if (route.def.method !== method) continue;
      const m = route.regex.exec(pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      for (let i = 0; i < route.keys.length; i += 1) {
        params[route.keys[i]] = decodeURIComponent(m[i + 1]);
      }
      return { route, params };
    }
    return null;
  }

  private enforceRateLimit(ctx: RequestContext): void {
    if (ctx.url.pathname === "/api/health" || ctx.url.pathname === "/api/ready" || ctx.url.pathname === "/metrics") {
      return;
    }
    const clientIp = (ctx.req.socket.remoteAddress ?? "local").replace(/^::ffff:/, "");
    const key = `${clientIp}:${ctx.req.headers["x-api-key"] ? "key" : "ip"}`;
    const result = this.limiter.consume(key);
    ctx.res.setHeader("X-RateLimit-Limit", String(result.limit));
    ctx.res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    ctx.res.setHeader("X-RateLimit-Reset", String(result.resetSec));
    if (!result.allowed) {
      throw new HttpError(429, "Rate limit exceeded. Retry shortly.");
    }
  }
}
