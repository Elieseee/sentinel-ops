import {
  calculateSloSnapshot,
  validateManifest,
  validateMonitorInput,
  type UpdateMonitorInput,
} from "@sentinel-ops/shared";
import { executeMonitorCheck } from "../../probing/engine.js";
import { executeManifestApply, planManifestApply } from "../../services/applyService.js";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const monitorRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/monitors",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { monitors: ctx.deps.db.listMonitorsWithStats(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/monitors",
    auth: true,
    scope: "monitors:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const validated = validateMonitorInput(body);
      if (!validated.ok) throw new HttpError(400, validated.errors.join(" "), validated.errors);

      const monitor = ctx.deps.db.monitors.create(principal.userId, validated.data);
      ctx.deps.db.audit.record(principal.userId, principal.email, "monitor.created", "monitor", monitor.id, {
        name: monitor.name,
        protocol: monitor.protocol,
      });
      ctx.deps.sse.broadcast(principal.userId, {
        type: "monitor",
        payload: monitor,
        timestamp: new Date().toISOString(),
      });
      sendJson(ctx, 201, { monitor });
    },
  },
  {
    method: "GET",
    pattern: "/api/monitors/:id",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const monitor = ctx.deps.db.monitors.get(principal.userId, ctx.params.id);
      if (!monitor) throw new HttpError(404, "Monitor not found.");
      sendJson(ctx, 200, { monitor: ctx.deps.db.enrichMonitor(monitor) });
    },
  },
  {
    method: "PATCH",
    pattern: "/api/monitors/:id",
    auth: true,
    scope: "monitors:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = (await readJsonBody(ctx.req)) as UpdateMonitorInput;
      const updated = ctx.deps.db.monitors.update(principal.userId, ctx.params.id, body);
      if (!updated) throw new HttpError(404, "Monitor not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, "monitor.updated", "monitor", updated.id);
      sendJson(ctx, 200, { monitor: updated });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/monitors/:id",
    auth: true,
    scope: "monitors:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const deleted = ctx.deps.db.monitors.delete(principal.userId, ctx.params.id);
      if (!deleted) throw new HttpError(404, "Monitor not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, "monitor.deleted", "monitor", ctx.params.id);
      sendJson(ctx, 200, { ok: true });
    },
  },
  {
    method: "POST",
    pattern: "/api/monitors/:id/probe",
    auth: true,
    scope: "monitors:read",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const monitor = ctx.deps.db.monitors.get(principal.userId, ctx.params.id);
      if (!monitor) throw new HttpError(404, "Monitor not found.");
      const outcome = await executeMonitorCheck(ctx.deps.db, ctx.deps.sse, monitor, {
        metrics: ctx.deps.metrics,
        webhookWorker: ctx.deps.webhookWorker,
      });
      sendJson(ctx, 200, outcome);
    },
  },
  {
    method: "GET",
    pattern: "/api/monitors/:id/checks",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const monitor = ctx.deps.db.monitors.get(principal.userId, ctx.params.id);
      if (!monitor) throw new HttpError(404, "Monitor not found.");
      const limit = Math.max(1, Math.min(500, Number(ctx.url.searchParams.get("limit") ?? 60)));
      sendJson(ctx, 200, { checks: ctx.deps.db.checks.listByMonitor(monitor.id, limit) });
    },
  },
  {
    method: "GET",
    pattern: "/api/monitors/:id/slo",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const monitor = ctx.deps.db.monitors.get(principal.userId, ctx.params.id);
      if (!monitor) throw new HttpError(404, "Monitor not found.");
      const checks = ctx.deps.db.checks.listByMonitor(monitor.id, 500);
      sendJson(ctx, 200, { slo: calculateSloSnapshot(checks, monitor.sloTargetPct) });
    },
  },
  {
    method: "POST",
    pattern: "/api/apply",
    auth: true,
    scope: "monitors:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const validated = validateManifest(body.manifest ?? body);
      if (!validated.ok) throw new HttpError(400, validated.errors.join(" "), validated.errors);
      const prune = body.prune === true;
      const dryRun = body.dryRun === true;

      if (dryRun) {
        const plan = planManifestApply(ctx.deps.db, principal.userId, validated.data, prune);
        sendJson(ctx, 200, { dryRun: true, plan });
        return;
      }
      const result = executeManifestApply(ctx.deps.db, principal.userId, principal.email, validated.data, prune);
      sendJson(ctx, 200, { dryRun: false, ...result });
    },
  },
];
