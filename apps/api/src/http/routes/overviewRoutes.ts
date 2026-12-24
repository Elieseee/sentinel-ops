import { requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const overviewRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/overview",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, ctx.deps.db.getOverview(principal.userId));
    },
  },
  {
    method: "GET",
    pattern: "/api/stream",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const unsubscribe = ctx.deps.sse.subscribe(principal.userId, ctx.res);
      ctx.req.on("close", unsubscribe);
    },
  },
];
