# SentinelOps v2.0

[![CI & Pages](https://github.com/Elieseee/sentinel-ops/actions/workflows/ci.yml/badge.svg)](https://github.com/Elieseee/sentinel-ops/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-live-34d399?logo=githubpages&logoColor=white)](https://elieseee.github.io/sentinel-ops/)
[![Node 22](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker GHCR](https://img.shields.io/badge/Docker-GHCR-2496ED?logo=docker&logoColor=white)](https://github.com/Elieseee/sentinel-ops/pkgs/container/sentinel-ops)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1-6BA539?logo=openapiinitiative&logoColor=white)](openapi.yaml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**SentinelOps** is a production-grade, self-hosted observability, SRE incident management, and Monitoring-as-Code platform built as a **5-package TypeScript monorepo** (`~10,200 LOC`, **66 tests across 19 suites**, **0 security findings**).

The backend runs with **zero runtime dependencies** on Node.js 22 (`node:sqlite` WAL with versioned migrations, `scrypt` password hashing, HS256 JWT + revocation, scoped SHA-256 API keys, token-bucket rate limiting, Prometheus `/metrics`, SSE streaming, and a persistent `HMAC-SHA256` webhook delivery queue with exponential backoff & Dead-Letter Queue replay).

**[Open Interactive Live Demo](https://elieseee.github.io/sentinel-ops/)** · **[Benchmarks](docs/BENCHMARKS.md)** · **[ADRs](docs/adr/)** · **[OpenAPI 3.1](openapi.yaml)**

![SentinelOps live observability dashboard](docs/screenshots/sentinel-ops-dashboard.png)

---

## Architecture

```mermaid
flowchart LR
  Web["apps/web (React 19 Console)"] --> API["apps/api (Node 22 Modular HTTP + SSE)"]
  CLI["apps/cli (sentinel Monitoring-as-Code)"] --> SDK["packages/sdk (Typed Client)"]
  SDK --> API
  Shared["packages/shared (Domain, SLO, Assertions, YAML, Post-Mortems)"] --> Web
  Shared --> CLI
  Shared --> SDK
  Shared --> API
  API --> DB[("SQLite WAL (v1→v5 Migrations, 10 Repos)")]
  API --> Workers["Probers (HTTP/TCP/DNS/TLS) · Webhook DLQ · Escalation"]
  API --> Metrics["GET /metrics (Prometheus)"]
```

### Monorepo Layout

| Package | Role | Key Modules |
| --- | --- | --- |
| `packages/shared` | Zero-dep domain kernel | SLO burn-rate, 90-day uptime buckets, 8-type assertion evaluator, YAML parser & diff planner, strict validators, Markdown post-mortem engine |
| `packages/sdk` | Typed zero-dep API SDK | `SentinelClient` (idempotent retries, timeout), `SentinelApiError`, `HMAC-SHA256` webhook verifier & header parser |
| `apps/api` | Zero-dep Node 22 backend | Versioned SQLite migrations (`v1`→`v5`), 10 repositories, RBAC + scoped API keys + rate limiting, HTTP/TCP/DNS/TLS probers, DLQ worker, escalation worker, Prometheus `/metrics`, modular router (11 route groups) |
| `apps/cli` | `sentinel` CLI (IaC) | `init`, `validate`, `plan`, `apply`, `status`, `probe`, `incidents`, `webhooks`, `verify-webhook` |
| `apps/web` | React 19 SRE Console | 8 views (Overview, Monitors, Incidents & Post-Mortems, Webhooks & DLQ, SLO & Maintenance, Public Status Page, Security & Audit, API & CLI), `Ctrl+K` Command Palette, Web Crypto HMAC verifier |

---

## Key Capabilities

- **Multi-Protocol Probing & Assertions** — Monitor `HTTP/HTTPS`, `TCP`, `DNS`, and `TLS` certificate expiry with 8 assertion types (`status`, `body_contains`, `body_regex`, `header_equals`, `json_path`, `latency_lt`, `tls_days_gt`, `dns_contains`).
- **Anti-Flapping & Maintenance Windows** — Per-monitor `failureThreshold` / `recoveryThreshold` hysteresis and active maintenance suppression that preserves SLO error budgets.
- **SLO Error Budgets & Burn Rate** — Real-time `healthy` / `warning` / `exhausted` classification plus rolling `p50` / `p95` / `p99` latency percentiles.
- **Incident Lifecycle & Post-Mortems** — Severity tiers (`SEV1`–`SEV3`), escalation policies, chronological timeline notes, and one-click structured Markdown post-mortem generation & export.
- **Persistent Webhooks & DLQ Replay** — Every delivery is persisted, signed with `HMAC-SHA256` (`X-Sentinel-Signature-256`), retried with exponential backoff, routed to `dead_letter` on exhaustion, and replayable via API/CLI/UI.
- **Public Status Pages** — Unauthenticated `/api/public/status/:slug` endpoint and visual 90-day daily uptime bar charts.
- **Security & Governance** — `scrypt` salted hashes, HS256 JWT with `jti` revocation, SHA-256 hashed scoped API keys (`sop_live_...`), 4-role RBAC (`owner`, `admin`, `responder`, `viewer`), token-bucket rate limiting (`429`), and immutable audit log.
- **Observability** — Structured JSON logging (`LOG_LEVEL`) and Prometheus exposition at `GET /metrics`.

---

## Benchmarks (Measured on Node `v26.15.1`, SQLite WAL)

| Workload | Throughput | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| SQLite WAL Check Ingestion | **9,689 checks/s** | — | — | — |
| `GET /api/health` (c=15, n=300) | **330 req/s** | 36.41 ms | 87.98 ms | 99.39 ms |
| `GET /metrics` (c=10, n=200) | **481 req/s** | 19.98 ms | 28.75 ms | 30.59 ms |
| `GET /api/overview` (20 monitors, c=8) | **32 req/s** | 231.02 ms | 415.25 ms | 436.69 ms |
| `POST /api/apply` dry-run (20 monitors) | — | **26.81 ms** | — | — |

See [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) for the full methodology and our `ROW_NUMBER()` vs indexed per-monitor `LIMIT` experiment showing why early-stop index seeks outperform partition sorting on embedded SQLite.

---

## Quickstart

### Docker (GHCR or Local Build)

```bash
# Run published image (available after v2.0.0 release)
docker run -p 4000:4000 -v sentinel_data:/data \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  ghcr.io/elieseee/sentinel-ops:latest

# Or build locally with Compose
docker compose up --build
```

### Monitoring-as-Code CLI

```bash
npx sentinel init -f sentinel.yaml
npx sentinel validate -f sentinel.yaml
npx sentinel plan -f sentinel.yaml --url http://localhost:4000 --api-key "$SENTINEL_API_KEY"
npx sentinel apply -f sentinel.yaml --prune --url http://localhost:4000 --api-key "$SENTINEL_API_KEY"
npx sentinel status
npx sentinel webhooks dlq
```

### TypeScript SDK

```ts
import { SentinelClient, verifyWebhookSignature } from "@sentinel-ops/sdk";

const client = new SentinelClient({
  baseUrl: "http://localhost:4000",
  apiKey: process.env.SENTINEL_API_KEY,
});

const overview = await client.getOverview();
console.log(`${overview.globalUptimePct}% uptime across ${overview.totalMonitors} monitors`);
```

### Local Development

```bash
npm install
npm run typecheck
npm test
npm run build
npm run bench
```

---

## Architecture Decision Records

- [ADR 001 — Embedded SQLite WAL via Node 22 `node:sqlite`](docs/adr/001-embedded-sqlite-wal.md)
- [ADR 002 — Multi-Protocol Probing & Anti-Flapping Hysteresis](docs/adr/002-multi-protocol-anti-flapping.md)
- [ADR 003 — Persistent Webhook Queue, Exponential Backoff & DLQ Replay](docs/adr/003-persistent-webhook-dlq.md)
- [ADR 004 — Declarative Monitoring-as-Code (`sentinel.yaml`) & Typed SDK](docs/adr/004-monitoring-as-code-cli.md)

## License

Released under the [MIT License](LICENSE).
