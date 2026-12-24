# Contributing to SentinelOps

## Local Setup

```bash
git clone https://github.com/Elieseee/sentinel-ops.git
cd sentinel-ops
npm install
npm run build
npm test
```

## Run Full Stack via Docker

```bash
docker compose up --build
```

## Checks Before PR

```bash
npm run typecheck
npm test
npm run build
```

- Keep `apps/api` and `packages/shared` at zero runtime dependencies (Node.js 22 built-ins only).
- Add unit or HTTP+SQLite integration tests under `tests/`.
- Follow [Conventional Commits](https://www.conventionalcommits.org/).
