import { verifyWebhookSignature, type SentinelClient } from "@sentinel-ops/sdk";
import { formatDeliveries } from "../format.js";

export async function runWebhooksCommand(
  client: SentinelClient,
  sub: string,
  targetId: string | undefined,
  asJson: boolean,
  out: (s: string) => void,
): Promise<number> {
  if (sub === "list" || !sub) {
    const res = await client.listWebhooks();
    out(
      asJson
        ? JSON.stringify(res, null, 2)
        : res.webhooks.map((w) => `${w.id.slice(0, 8)}  ${w.name}  ${w.url}  (${w.eventTypes.join(",")})`).join("\n") || "No webhooks configured.",
    );
    return 0;
  }
  if (sub === "dlq") {
    const res = await client.listDeliveries("dead_letter");
    out(asJson ? JSON.stringify(res, null, 2) : formatDeliveries(res.deliveries));
    return 0;
  }
  if (sub === "replay") {
    if (!targetId) {
      out("Usage: sentinel webhooks replay <delivery-id>");
      return 1;
    }
    const res = await client.replayDelivery(targetId);
    out(asJson ? JSON.stringify(res, null, 2) : `Replayed delivery ${res.delivery.id}: ${res.delivery.status}`);
    return 0;
  }
  out(`Unknown webhooks subcommand: ${sub}`);
  return 1;
}

export function runVerifyWebhookCommand(
  payload: string | undefined,
  signingKey: string | undefined,
  timestamp: string | undefined,
  signature: string | undefined,
  out: (s: string) => void,
): number {
  if (!payload || !signingKey || !timestamp || !signature) {
    out("Usage: sentinel verify-webhook --payload <json> --key <key> --timestamp <iso> --signature <sig>");
    return 1;
  }
  const ok = verifyWebhookSignature(payload, signingKey, timestamp, signature);
  out(ok ? "Signature valid." : "Signature invalid.");
  return ok ? 0 : 1;
}
