import { validateWebhookInput, type WebhookDeliveryStatus } from "@sentinel-ops/shared";
import { enqueueWebhookEvent } from "../../workers/webhookWorker.js";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const webhookRoutes: RouteDef[] = [
  {
    method: "GET",
    pattern: "/api/webhooks",
    auth: true,
    scope: "webhooks:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      sendJson(ctx, 200, { webhooks: ctx.deps.db.webhooks.list(principal.userId) });
    },
  },
  {
    method: "POST",
    pattern: "/api/webhooks",
    auth: true,
    scope: "webhooks:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const body = await readJsonBody(ctx.req);
      const validated = validateWebhookInput(body);
      if (!validated.ok) throw new HttpError(400, validated.errors.join(" "), validated.errors);
      const webhook = ctx.deps.db.webhooks.create(
        principal.userId,
        validated.data.name,
        validated.data.url,
        validated.data.secret,
        validated.data.eventTypes,
      );
      ctx.deps.db.audit.record(principal.userId, principal.email, "webhook.created", "webhook", webhook.id, {
        name: webhook.name,
      });
      sendJson(ctx, 201, { webhook });
    },
  },
  {
    method: "DELETE",
    pattern: "/api/webhooks/:id",
    auth: true,
    scope: "webhooks:write",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const deleted = ctx.deps.db.webhooks.delete(principal.userId, ctx.params.id);
      if (!deleted) throw new HttpError(404, "Webhook not found.");
      ctx.deps.db.audit.record(principal.userId, principal.email, "webhook.deleted", "webhook", ctx.params.id);
      sendJson(ctx, 200, { ok: true });
    },
  },
  {
    method: "POST",
    pattern: "/api/webhooks/:id/test",
    auth: true,
    scope: "webhooks:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const record = ctx.deps.db.webhooks.getRecord(principal.userId, ctx.params.id);
      if (!record) throw new HttpError(404, "Webhook not found.");
      const payload = JSON.stringify({
        event: "webhook.test",
        timestamp: new Date().toISOString(),
        data: { message: "SentinelOps test delivery" },
      });
      const delivery = ctx.deps.db.webhooks.enqueueDelivery(record, "webhook.test", payload, 3);
      await ctx.deps.webhookWorker.processDue();
      const updated = ctx.deps.db.webhooks.getDelivery(principal.userId, delivery.id);
      sendJson(ctx, 200, { delivery: updated ?? delivery });
    },
  },
  {
    method: "GET",
    pattern: "/api/webhooks/deliveries",
    auth: true,
    scope: "webhooks:read",
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const rawStatus = ctx.url.searchParams.get("status");
      const status =
        rawStatus === "pending" ||
        rawStatus === "delivered" ||
        rawStatus === "retrying" ||
        rawStatus === "dead_letter"
          ? (rawStatus as WebhookDeliveryStatus)
          : undefined;
      sendJson(ctx, 200, {
        deliveries: ctx.deps.db.webhooks.listDeliveries(principal.userId, status, 100),
      });
    },
  },
  {
    method: "POST",
    pattern: "/api/webhooks/deliveries/:id/replay",
    auth: true,
    scope: "webhooks:write",
    handler: async (ctx) => {
      const principal = requirePrincipal(ctx);
      const replayed = await ctx.deps.webhookWorker.replay(principal.userId, ctx.params.id);
      if (!replayed) throw new HttpError(404, "Webhook delivery not found.");
      ctx.deps.db.audit.record(
        principal.userId,
        principal.email,
        "webhook.delivery.replayed",
        "webhook_delivery",
        replayed.id,
      );
      sendJson(ctx, 200, { delivery: replayed });
    },
  },
];

export { enqueueWebhookEvent };
