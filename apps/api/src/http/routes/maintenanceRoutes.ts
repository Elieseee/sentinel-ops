import { validateMaintenanceInput } from "@sentinel-ops/shared";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const maintenanceRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/maintenance",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { windows: ctx.deps.db.maintenance.list(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/maintenance",
    auth: true,
    scope: "monitors:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const validated = validateMaintenanceInput(body);
      if (!validated.ok) throw new HttpError(400, validated.errors.join(" "), validated.errors);
      const window = ctx.deps.db.maintenance.create(principal.userId, validated.data);
      ctx.deps.db.audit.record(principal.userId, principal.email, "maintenance.created", "maintenance", window.id, {
        name: window.name,
      });
      sendJson(ctx, 201, { window });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/maintenance/:id",
    auth: true,
    scope: "monitors:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const deleted = ctx.deps.db.maintenance.delete(principal.userId, ctx.params.id);
      if (!deleted) throw new HttpError(404, "Maintenance window not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, "maintenance.deleted", "maintenance", ctx.params.id);
      sendJson(ctx, 200, { ok: true });
    },
  },
];
