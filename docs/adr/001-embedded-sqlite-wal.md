# ADR 001: Embedded SQLite WAL via Node 22 `node:sqlite`

## Status
Accepted (v1.0, extended with versioned migrations in v2.0)

## Context
Self-hosted observability platforms frequently require operators to run PostgreSQL, Redis, and a separate migration container before monitoring a single endpoint. For single-node and mid-sized fleets, this operational overhead slows adoption and complicates reproducible testing.

## Decision
Use Node 22's built-in `node:sqlite` (`DatabaseSync`) configured with:
- `PRAGMA journal_mode = WAL;` for concurrent reads alongside writes
- `PRAGMA foreign_keys = ON;` for referential integrity
- `PRAGMA busy_timeout = 5000;` to absorb bursty probe writes
- Versioned, idempotent transactional migrations tracked in `schema_migrations` (`v1` → `v5`)
- Repository isolation (`apps/api/src/db/repositories/`) so storage stays swappable if horizontal scaling ever demands PostgreSQL.

## Consequences
- **Positive:** Zero external database dependency, sub-millisecond local reads, single-container Docker deployment, fast in-memory (`:memory:`) integration tests.
- **Negative:** Single-writer ceiling constrains multi-node active-active API deployments; mitigated by keeping SQL encapsulated behind repository classes.
