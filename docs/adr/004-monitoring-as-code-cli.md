# ADR 004: Declarative Monitoring-as-Code (`sentinel.yaml`) & Typed SDK

## Status
Accepted (v2.0)

## Context
Clicking through a UI to manage dozens of monitors leads to configuration drift and missing peer review. Platform teams expect infrastructure monitors to live in Git alongside Terraform/Kubernetes manifests and reconcile cleanly in CI/CD.

## Decision
- Ship a zero-dependency YAML subset parser/serializer and pure diff planner (`computeManifestDiff`) in `@sentinel-ops/shared`.
- Expose idempotent reconciliation at `POST /api/apply` supporting `dryRun` (`plan`) and optional `prune`.
- Ship a typed zero-dependency `@sentinel-ops/sdk` client (with automatic retry for idempotent requests) and `@sentinel-ops/cli` (`sentinel init|validate|plan|apply|status|incidents|webhooks`).

## Consequences
- **Positive:** Monitors are version-controlled, reviewable in pull requests, and reconcilable with a single CI command using scoped API keys (`monitors:write`).
- **Negative:** The built-in YAML parser intentionally covers a clean manifest subset rather than full YAML 1.2 anchors/aliases, keeping runtime dependencies at zero.
