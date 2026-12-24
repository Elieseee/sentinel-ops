# ADR 002: Multi-Protocol Probing & Anti-Flapping Hysteresis

## Status
Accepted (v2.0)

## Context
Real production outages are not limited to HTTP 5xx errors: database port exhaustion, DNS misconfigurations, and silent TLS certificate expiry cause severe incidents. At the same time, single transient packet drops cause alert fatigue when incidents open immediately on failure #1.

## Decision
- Extract protocol-specific probers (`http`, `tcp`, `dns`, `tls`) behind a single `runProbe()` router with pure assertion evaluation in `@sentinel-ops/shared`.
- Add per-monitor hysteresis: `failureThreshold` (consecutive failures required before opening an incident) and `recoveryThreshold` (consecutive successes required before resolving).
- Check active `maintenance_windows` prior to incident creation, marking checks `suppressedByMaintenance = true` so SLO error budgets remain unpolluted.

## Consequences
- **Positive:** Unified incident lifecycle across L4/L7/DNS/TLS; dramatically reduced alert noise.
- **Negative:** Slightly slower initial detection when `failureThreshold > 1` (bounded by `intervalSec * failureThreshold`).
