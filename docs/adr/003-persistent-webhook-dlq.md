# ADR 003: Persistent Webhook Queue, Exponential Backoff & DLQ Replay

## Status
Accepted (v2.0)

## Context
In v1.0, outbound webhooks were dispatched fire-and-forget. If a downstream receiver (Slack, PagerDuty, custom incident bot) returned `502`/`503` or timed out during an incident, the notification was permanently lost.

## Decision
Persist every outbound webhook event in the `webhook_deliveries` table and process deliveries via `WebhookWorker`:
- Signs each payload with `HMAC-SHA256` (`X-Sentinel-Signature-256`) and includes `X-Sentinel-Delivery-Id` + `X-Sentinel-Attempt` for receiver idempotency.
- Retries failed deliveries with exponential backoff (`baseDelayMs * 2^(attempt - 1)`).
- Transitions deliveries to `dead_letter` once `attempts >= maxAttempts`.
- Exposes one-click API/CLI/UI replay (`POST /api/webhooks/deliveries/:id/replay`).

## Consequences
- **Positive:** Zero silent notification loss during downstream outages; full delivery observability and auditability.
- **Negative:** Requires background worker polling and periodic retention pruning for long-running deployments.
