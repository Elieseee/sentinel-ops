import { sendJson, sendText, type RouteDef } from "../context.js";

export const healthRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/health",
    auth: false,
    handler: (ctx) => {
      sendJson(ctx, 200, {
        status: "ok",
        service: "sentinel-ops",
        version: "2.0.0",
        schemaVersion: ctx.deps.db.schemaVersion(),
      });
    },
  },
  {
    method: "GET",
    pattern: "/api/ready",
    auth: false,
    handler: (ctx) => {
      const schemaVersion = ctx.deps.db.schemaVersion();
      sendJson(ctx, 200, {
        ready: schemaVersion >= 5,
        schemaVersion,
        sseClients: ctx.deps.sse.clientCount(),
      });
    },
  },
  {
    method: "GET",
    pattern: "/metrics",
    auth: false,
    handler: (ctx) => {
      sendText(ctx, 200, "text/plain; version=0.0.4; charset=utf-8", ctx.deps.metrics.renderPrometheus());
    },
  },
];
