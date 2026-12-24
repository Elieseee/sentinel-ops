# SentinelOps v2.0.0 — Reproducible Benchmarks

Measured locally using the bundled benchmark harness ([`scripts/bench.mjs`](../scripts/bench.mjs)):

```bash
npm run bench
```

## Environment
- **Runtime:** Node.js `v26.15.1` (Windows x64)
- **Storage:** Embedded `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`
- **Dataset:** 20 multi-protocol monitors, 2,000 ingested check records
- **Transport:** Real loopback HTTP (`127.0.0.1`), zero mocks

## Results (Latest Run — Indexed Per-Monitor Overview)

| Workload | Requests | Concurrency | Throughput | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SQLite WAL Check Ingestion (transactional) | 2,000 checks | 1 | **9,689 checks/s** | — | — | — |
| `GET /api/health` | 300 | 15 | **330 req/s** | 36.41 ms | 87.98 ms | 99.39 ms |
| `GET /metrics` (Prometheus exposition) | 200 | 10 | **481 req/s** | 19.98 ms | 28.75 ms | 30.59 ms |
| `GET /api/overview` (20 monitors, 60 checks ea.) | 120 | 8 | **32 req/s** | 231.02 ms | 415.25 ms | 436.69 ms |
| `POST /api/apply` dry-run diff (20 monitors) | 1 | 1 | — | **26.81 ms** | — | — |

## Query Strategy Experiment: `ROW_NUMBER()` vs Indexed Per-Monitor `LIMIT`

A classic anti-N+1 optimization replaces N per-monitor `SELECT ... LIMIT 60` queries with a single SQL window-function query (`ROW_NUMBER() OVER (PARTITION BY monitor_id ORDER BY checked_at DESC)`). We benchmarked both against the exact same 20-monitor / 2,000-check SQLite WAL database:

| Strategy for `listMonitorsWithStats` | Throughput | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| Single `ROW_NUMBER()` window query | 21 req/s | 377.72 ms | 475.22 ms | 484.37 ms |
| **Indexed per-monitor `LIMIT 60` (shipped)** | **32–39 req/s** | **196.78–231.02 ms** | **236.43–415.25 ms** | **252.24–436.69 ms** |

**Takeaway:** Because embedded SQLite incurs **zero network round-trip time**, issuing 20 indexed seeks that stop early on `idx_checks_monitor_time (monitor_id, checked_at DESC)` outperforms a single partition-wide sort/temp B-tree by **~1.5×–1.9×**. The batch method `CheckRepo.listRecentForMonitors()` remains available and unit-tested for future external-database adapters where network RTT dominates.
