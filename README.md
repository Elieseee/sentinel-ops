# SentinelOps

[![CI & Pages](https://github.com/Elieseee/sentinel-ops/actions/workflows/ci.yml/badge.svg)](https://github.com/Elieseee/sentinel-ops/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-live-34d399?logo=githubpages&logoColor=white)](https://elieseee.github.io/sentinel-ops/)
[![Node 22](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**SentinelOps** is a full-stack, self-hosted uptime monitoring, incident management, and signed-webhook platform packaged as a **TypeScript monorepo** (`packages/shared`, `apps/api`, `apps/web`). The backend runs with **zero runtime dependencies** on Node.js 22 (`node:sqlite` WAL, `scrypt` password hashing, HS256 JWT, `HMAC-SHA256` webhooks, and real-time Server-Sent Events).

**[Open Interactive Live Demo](https://elieseee.github.io/sentinel-ops/)**

![SentinelOps live observability dashboard](docs/screenshots/sentinel-ops-dashboard.png)

---

## Architecture

```text
sentinel-ops/
├── packages/shared/       # Shared strict TypeScript types & SLO analytics (p95, uptime, MTTR)
├── apps/api/              # Zero-dependency Node 22 HTTP + SQLite API
│   ├── src/auth.ts        # scrypt salted hashing & HS256 JWT verification (timingSafeEqual)
│   ├── src/db.ts          # node:sqlite WAL schema, migrations & typed repositories
│   ├── src/prober.ts      # AbortController HTTP prober & auto-incident open/resolve lifecycle
│   ├── src/webhooks.ts    # HMAC-SHA256 signed webhook dispatcher
│   ├── src/sse.ts         # Per-user Server-Sent Events broadcaster
│   └── src/app.ts         # REST router, security headers & SPA static fallback
├── apps/web/              # React 19 + Vite 6 observability dashboard
│   └── src/api/demoStore.ts  # Full client-side interactive simulation for GitHub Pages
├── tests/                 # Unit + real HTTP/SQLite integration tests (Vitest)
├── Dockerfile             # Multi-stage production image with /api/health HEALTHCHECK
├── docker-compose.yml     # One-command self-hosted deployment with persistent volume
└── openapi.yaml           # OpenAPI 3.1.0 API specification
```

---

## Key Features

- **Automated Incident Lifecycle** — Probes auto-open incidents on HTTP/timeout/body-check failure and auto-resolve them on recovery, tracking live **MTTR** and 30-bar uptime timelines.
- **Secure Authentication** — `scrypt` per-user salted password hashes and constant-time HS256 JWT verification (`timingSafeEqual`).
- **Signed Webhook Delivery** — Outbound alerts include `X-Sentinel-Signature-256` (`HMAC-SHA256`), timestamp, and event headers, plus an interactive browser verifier powered by `crypto.subtle`.
- **Real-Time SSE Updates** — Instant dashboard updates via `/api/stream` whenever a check completes or an incident changes state.
- **Production-Ready Docker** — Multi-stage `node:22-slim` container serving both the API and compiled React SPA on port `4000` with persistent SQLite volume.
- **Zero-Friction Live Demo** — Static deployment on GitHub Pages runs a stateful interactive simulation (add monitors, simulate outages, acknowledge/resolve incidents, test HMAC webhook signatures).

---

## Quickstart (Self-Hosted via Docker)

```bash
git clone https://github.com/Elieseee/sentinel-ops.git
cd sentinel-ops
docker compose up --build
# Open http://localhost:4000
```

## Local Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

## License

Released under the [MIT License](LICENSE).
