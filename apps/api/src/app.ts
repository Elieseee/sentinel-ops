import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, resolve } from "node:path";
import type { CreateMonitorInput, IncidentStatus } from "@sentinel-ops/shared";
import { hashPassword, signJwt, verifyJwt, verifyPassword, type JwtClaims } from "./auth.js";
import { loadConfig, type AppConfig } from "./config.js";
import { SentinelDb } from "./db.js";
import { executeMonitorCheck } from "./prober.js";
import { SseBroker } from "./sse.js";

const MAX_BODY_BYTES = 256 * 1024;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function sendJson(res: ServerResponse, status: number, body: unknown, corsOrigin: string): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("Request body exceeds 256 KB limit.");
    chunks.push(buf);
  }
  if (total === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function extractAuth(req: IncomingMessage, secret: string): JwtClaims | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  return verifyJwt(header.slice(7).trim(), secret);
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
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

export interface SentinelApp {
  server: Server;
  db: SentinelDb;
  sse: SseBroker;
  config: AppConfig;
  start: (port?: number) => Promise<number>;
  close: () => Promise<void>;
}

export function createApp(overrides: Partial<AppConfig> = {}): SentinelApp {
  const config = loadConfig(overrides);
  const db = new SentinelDb(config.dbPath);
  const sse = new SseBroker();
  if (config.seedDemo) db.seedDemoData();

  const server = createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;

    if (method === "OPTIONS") {
      sendJson(res, 204, {}, config.corsOrigin);
      return;
    }

    try {
      if (pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, { status: "ok", service: "sentinel-ops", version: "1.0.0" }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/auth/register" && method === "POST") {
        const body = await readJsonBody(req);
        const email = typeof body.email === "string" ? body.email : "";
        const name = typeof body.name === "string" ? body.name : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (!email.includes("@") || !name.trim() || password.length < 6) {
          sendJson(res, 400, { error: "Valid email, name, and 6+ char password required." }, config.corsOrigin);
          return;
        }
        if (db.findUserByEmail(email)) {
          sendJson(res, 409, { error: "Email is already registered." }, config.corsOrigin);
          return;
        }
        const user = db.createUser(email, name, hashPassword(password));
        const token = signJwt({ sub: user.id, email: user.email, name: user.name }, config.jwtSecret);
        sendJson(res, 201, { user, token }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/auth/login" && method === "POST") {
        const body = await readJsonBody(req);
        const email = typeof body.email === "string" ? body.email : "";
        const password = typeof body.password === "string" ? body.password : "";
        const user = db.findUserByEmail(email);
        if (!user || !verifyPassword(password, user.passwordHash)) {
          sendJson(res, 401, { error: "Invalid email or password." }, config.corsOrigin);
          return;
        }
        const token = signJwt({ sub: user.id, email: user.email, name: user.name }, config.jwtSecret);
        sendJson(
          res,
          200,
          { user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt }, token },
          config.corsOrigin,
        );
        return;
      }

      if (!pathname.startsWith("/api/")) {
        if (config.staticDir && serveStatic(config.staticDir, pathname, res)) return;
        sendJson(res, 404, { error: "Not found" }, config.corsOrigin);
        return;
      }

      const claims = extractAuth(req, config.jwtSecret);
      if (!claims) {
        sendJson(res, 401, { error: "Authentication required." }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/auth/me" && method === "GET") {
        const user = db.findUserById(claims.sub);
        if (!user) {
          sendJson(res, 404, { error: "User not found." }, config.corsOrigin);
          return;
        }
        sendJson(res, 200, { user }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/stream" && method === "GET") {
        const unsubscribe = sse.subscribe(claims.sub, res);
        req.on("close", unsubscribe);
        return;
      }

      if (pathname === "/api/overview" && method === "GET") {
        sendJson(res, 200, db.getOverview(claims.sub), config.corsOrigin);
        return;
      }

      if (pathname === "/api/monitors" && method === "GET") {
        sendJson(res, 200, { monitors: db.listMonitorsWithStats(claims.sub) }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/monitors" && method === "POST") {
        const body = await readJsonBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const targetUrl = typeof body.url === "string" ? body.url.trim() : "";
        if (!name || !isValidHttpUrl(targetUrl)) {
          sendJson(res, 400, { error: "Monitor requires a name and valid http(s) URL." }, config.corsOrigin);
          return;
        }
        const input: CreateMonitorInput = {
          name,
          url: targetUrl,
          method: body.method === "HEAD" ? "HEAD" : "GET",
          intervalSec: typeof body.intervalSec === "number" ? body.intervalSec : 30,
          timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : 5000,
          expectedStatus: typeof body.expectedStatus === "number" ? body.expectedStatus : 200,
          expectedBody: typeof body.expectedBody === "string" ? body.expectedBody : null,
        };
        const monitor = db.createMonitor(claims.sub, input);
        sse.broadcast(claims.sub, { type: "monitor", payload: monitor, timestamp: new Date().toISOString() });
        sendJson(res, 201, { monitor }, config.corsOrigin);
        return;
      }

      const probeMatch = /^\/api\/monitors\/([^/]+)\/probe$/.exec(pathname);
      if (probeMatch && method === "POST") {
        const monitor = db.getMonitor(claims.sub, probeMatch[1]);
        if (!monitor) {
          sendJson(res, 404, { error: "Monitor not found." }, config.corsOrigin);
          return;
        }
        const outcome = await executeMonitorCheck(db, sse, monitor);
        sendJson(res, 200, outcome, config.corsOrigin);
        return;
      }

      const monitorMatch = /^\/api\/monitors\/([^/]+)$/.exec(pathname);
      if (monitorMatch) {
        if (method === "PATCH") {
          const body = await readJsonBody(req);
          const updated = db.updateMonitor(claims.sub, monitorMatch[1], body);
          if (!updated) {
            sendJson(res, 404, { error: "Monitor not found." }, config.corsOrigin);
            return;
          }
          sendJson(res, 200, { monitor: updated }, config.corsOrigin);
          return;
        }
        if (method === "DELETE") {
          const deleted = db.deleteMonitor(claims.sub, monitorMatch[1]);
          sendJson(res, deleted ? 200 : 404, deleted ? { ok: true } : { error: "Monitor not found." }, config.corsOrigin);
          return;
        }
      }

      if (pathname === "/api/incidents" && method === "GET") {
        const rawStatus = url.searchParams.get("status");
        const status =
          rawStatus === "open" || rawStatus === "acknowledged" || rawStatus === "resolved"
            ? rawStatus
            : undefined;
        sendJson(res, 200, { incidents: db.listIncidents(claims.sub, status) }, config.corsOrigin);
        return;
      }

      const incMatch = /^\/api\/incidents\/([^/]+)$/.exec(pathname);
      if (incMatch && method === "PATCH") {
        const body = await readJsonBody(req);
        const status = body.status as IncidentStatus;
        if (status !== "open" && status !== "acknowledged" && status !== "resolved") {
          sendJson(res, 400, { error: "Invalid incident status." }, config.corsOrigin);
          return;
        }
        const incident = db.updateIncidentStatus(claims.sub, incMatch[1], status);
        if (!incident) {
          sendJson(res, 404, { error: "Incident not found." }, config.corsOrigin);
          return;
        }
        sse.broadcast(claims.sub, { type: "incident", payload: incident, timestamp: new Date().toISOString() });
        sendJson(res, 200, { incident }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/webhooks" && method === "GET") {
        sendJson(res, 200, { webhooks: db.listWebhooks(claims.sub) }, config.corsOrigin);
        return;
      }

      if (pathname === "/api/webhooks" && method === "POST") {
        const body = await readJsonBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const targetUrl = typeof body.url === "string" ? body.url.trim() : "";
        const secret = typeof body.secret === "string" ? body.secret : "";
        if (!name || !isValidHttpUrl(targetUrl) || secret.length < 8) {
          sendJson(res, 400, { error: "Webhook requires name, valid URL, and 8+ char secret." }, config.corsOrigin);
          return;
        }
        const webhook = db.createWebhook(claims.sub, name, targetUrl, secret);
        sendJson(res, 201, { webhook }, config.corsOrigin);
        return;
      }

      const whMatch = /^\/api\/webhooks\/([^/]+)$/.exec(pathname);
      if (whMatch && method === "DELETE") {
        const deleted = db.deleteWebhook(claims.sub, whMatch[1]);
        sendJson(res, deleted ? 200 : 404, deleted ? { ok: true } : { error: "Webhook not found." }, config.corsOrigin);
        return;
      }

      sendJson(res, 404, { error: "Endpoint not found." }, config.corsOrigin);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 400, { error: msg }, config.corsOrigin);
    }
  });

  return {
    server,
    db,
    sse,
    config,
    start: (port = config.port) =>
      new Promise<number>((resolvePort) => {
        server.listen(port, () => {
          const addr = server.address();
          resolvePort(typeof addr === "object" && addr ? addr.port : port);
        });
      }),
    close: () =>
      new Promise<void>((resolveClose) => {
        sse.closeAll();
        server.close(() => {
          db.close();
          resolveClose();
        });
      }),
  };
}
