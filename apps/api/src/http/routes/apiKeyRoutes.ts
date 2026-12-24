import { ALL_API_KEY_SCOPES, type ApiKeyScope } from "@sentinel-ops/shared";
import { generateApiKey } from "../../security/apiKeys.js";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

const VALID_SCOPES = new Set<string>(ALL_API_KEY_SCOPES);

export const apiKeyRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/keys",
    auth: true,
    scope: "keys:manage",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { keys: ctx.deps.db.apiKeys.list(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/keys",
    auth: true,
    scope: "keys:manage",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) throw new HttpError(400, "API key name is required.");

      const rawScopes = Array.isArray(body.scopes) ? body.scopes : ["monitors:read", "incidents:read"];
      const scopes = rawScopes.filter((s): s is ApiKeyScope => typeof s === "string" && VALID_SCOPES.has(s));
      if (scopes.length === 0) throw new HttpError(400, "At least one valid scope is required.");

      const generated = generateApiKey();
      const record = ctx.deps.db.apiKeys.create(
        principal.userId,
        name,
        generated.prefix,
        generated.hash,
        scopes,
      );
      ctx.deps.db.audit.record(principal.userId, principal.email, "api_key.created", "api_key", record.id, {
        name,
        scopes,
      });
      sendJson(ctx, 201, { key: record, plaintext: generated.plaintext });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/keys/:id",
    auth: true,
    scope: "keys:manage",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const revoked = ctx.deps.db.apiKeys.revoke(principal.userId, ctx.params.id);
      if (!revoked) throw new HttpError(404, "API key not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, "api_key.revoked", "api_key", ctx.params.id);
      sendJson(ctx, 200, { ok: true });
    },
  },
];
