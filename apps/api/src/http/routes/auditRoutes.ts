import { requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const auditRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/audit",
    auth: true,
    scope: "audit:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const action = ctx.url.searchParams.get("action") ?? undefined;
      const resource = ctx.url.searchParams.get("resource") ?? undefined;
      const limit = Number(ctx.url.searchParams.get("limit") ?? 50);
      sendJson(ctx, 200, {
        entries: ctx.deps.db.audit.list(principal.userId, { action, resource, limit }),
      });
    },
  },
];
