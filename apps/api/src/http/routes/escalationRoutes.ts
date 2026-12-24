import type { EscalationStep } from "@sentinel-ops/shared";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const escalationRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/escalations",
    auth: true,
    scope: "incidents:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { policies: ctx.deps.db.escalations.list(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/escalations",
    auth: true,
    scope: "incidents:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const steps = Array.isArray(body.steps) ? (body.steps as EscalationStep[]) : [];
      if (!name || steps.length === 0) {
        throw new HttpError(400, "Escalation policy requires a name and at least one step.");
      }
      const policy = ctx.deps.db.escalations.create(
        principal.userId,
        name,
        steps,
        body.isDefault === true,
      );
      ctx.deps.db.audit.record(principal.userId, principal.email, "escalation.created", "escalation", policy.id);
      sendJson(ctx, 201, { policy });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/escalations/:id",
    auth: true,
    scope: "incidents:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const deleted = ctx.deps.db.escalations.delete(principal.userId, ctx.params.id);
      if (!deleted) throw new HttpError(404, "Escalation policy not found.");
      sendJson(ctx, 200, { ok: true });
    },
  },
];
