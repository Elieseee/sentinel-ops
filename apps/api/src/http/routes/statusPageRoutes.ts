import { validateStatusPageInput } from "@sentinel-ops/shared";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const statusPageRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/public/status/:slug",
    auth: false,
    handler: (ctx) => {
      const snapshot = ctx.deps.db.getPublicStatus(ctx.params.slug);
      if (!snapshot) throw new HttpError(404, "Public status page not found.");
      sendJson(ctx, 200, snapshot);
    },
  },
  {
    method: "GET",
    pattern: "/api/status-pages",
    auth: true,
    scope: "monitors:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { statusPages: ctx.deps.db.statusPages.list(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/status-pages",
    auth: true,
    scope: "statuspage:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const validated = validateStatusPageInput(body);
      if (!validated.ok) throw new HttpError(400, validated.errors.join(" "), validated.errors);
      if (ctx.deps.db.statusPages.getBySlug(validated.data.slug)) {
        throw new HttpError(409, "Status page slug is already taken.");
      }
      const statusPage = ctx.deps.db.statusPages.create(principal.userId, validated.data);
      ctx.deps.db.audit.record(principal.userId, principal.email, "statuspage.created", "status_page", statusPage.id, {
        slug: statusPage.slug,
      });
      sendJson(ctx, 201, { statusPage });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/status-pages/:id",
    auth: true,
    scope: "statuspage:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const deleted = ctx.deps.db.statusPages.delete(principal.userId, ctx.params.id);
      if (!deleted) throw new HttpError(404, "Status page not found.");
      sendJson(ctx, 200, { ok: true });
    },
  },
];
