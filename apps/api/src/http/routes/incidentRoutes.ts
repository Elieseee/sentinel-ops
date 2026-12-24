import type { IncidentSeverity, IncidentStatus } from "@sentinel-ops/shared";
import { buildAndSavePostMortem } from "../../services/postmortemService.js";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const incidentRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/incidents",
    auth: true,
    scope: "incidents:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const rawStatus = ctx.url.searchParams.get("status");
      const rawSeverity = ctx.url.searchParams.get("severity");
      const status =
        rawStatus === "open" || rawStatus === "acknowledged" || rawStatus === "resolved"
          ? (rawStatus as IncidentStatus)
          : undefined;
      const severity =
        rawSeverity === "sev1" || rawSeverity === "sev2" || rawSeverity === "sev3"
          ? (rawSeverity as IncidentSeverity)
          : undefined;
      sendJson(ctx, 200, { incidents: ctx.deps.db.incidents.list(principal.userId, status, severity) });
    },
  },
  {
    method: "GET",
    pattern: "/api/incidents/:id",
    auth: true,
    scope: "incidents:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const incident = ctx.deps.db.incidents.getById(principal.userId, ctx.params.id);
      if (!incident) throw new HttpError(404, "Incident not found.");
      const events = ctx.deps.db.incidents.listEvents(incident.id);
      sendJson(ctx, 200, { incident, events });
    },
  },
  {
    method: "PATCH",
    pattern: "/api/incidents/:id",
    auth: true,
    scope: "incidents:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const status = body.status as IncidentStatus;
      if (status !== "open" && status !== "acknowledged" && status !== "resolved") {
        throw new HttpError(400, "Invalid incident status.");
      }
      const assignedTo = typeof body.assignedTo === "string" ? body.assignedTo : undefined;
      const incident = ctx.deps.db.incidents.updateStatus(
        principal.userId,
        ctx.params.id,
        status,
        principal.email,
        assignedTo,
      );
      if (!incident) throw new HttpError(404, "Incident not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, `incident.${status}`, "incident", incident.id);
      ctx.deps.sse.broadcast(principal.userId, {
        type: "incident",
        payload: incident,
        timestamp: new Date().toISOString(),
      });
      sendJson(ctx, 200, { incident });
    },
  },
  {
    method: "GET",
    pattern: "/api/incidents/:id/notes",
    auth: true,
    scope: "incidents:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const incident = ctx.deps.db.incidents.getById(principal.userId, ctx.params.id);
      if (!incident) throw new HttpError(404, "Incident not found.");
      sendJson(ctx, 200, { events: ctx.deps.db.incidents.listEvents(incident.id) });
    },
  },
  {
    method: "POST",
    pattern: "/api/incidents/:id/notes",
    auth: true,
    scope: "incidents:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const incident = ctx.deps.db.incidents.getById(principal.userId, ctx.params.id);
      if (!incident) throw new HttpError(404, "Incident not found.");
      const body = await readJsonBody(ctx.req);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) throw new HttpError(400, "Note message is required.");
      const event = ctx.deps.db.incidents.addEvent(incident.id, "note", principal.email, message);
      sendJson(ctx, 201, { event });
    },
  },
  {
    method: "POST",
    pattern: "/api/incidents/:id/postmortem",
    auth: true,
    scope: "incidents:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const report = buildAndSavePostMortem(ctx.deps.db, principal.userId, ctx.params.id, principal.email);
      if (!report) throw new HttpError(404, "Incident not found.");
      sendJson(ctx, 200, { report });
    },
  },
];
