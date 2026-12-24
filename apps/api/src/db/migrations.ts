import type { DatabaseSync } from "node:sqlite";

interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

function getColumns(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function addColumnIfMissing(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string,
): void {
  if (!getColumns(db, table).has(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS monitors (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          url TEXT NOT NULL,
          method TEXT NOT NULL DEFAULT 'GET',
          interval_sec INTEGER NOT NULL DEFAULT 30,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          expected_status INTEGER NOT NULL DEFAULT 200,
          expected_body TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS checks (
          id TEXT PRIMARY KEY,
          monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
          ok INTEGER NOT NULL,
          status_code INTEGER,
          latency_ms INTEGER NOT NULL,
          error TEXT,
          checked_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_checks_monitor_time ON checks(monitor_id, checked_at DESC);

        CREATE TABLE IF NOT EXISTS incidents (
          id TEXT PRIMARY KEY,
          monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL,
          title TEXT NOT NULL,
          error TEXT NOT NULL,
          started_at TEXT NOT NULL,
          acknowledged_at TEXT,
          resolved_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_incidents_user_status ON incidents(user_id, status);

        CREATE TABLE IF NOT EXISTS webhooks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          url TEXT NOT NULL,
          secret TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    name: "v2_monitors_and_checks",
    up: (db) => {
      addColumnIfMissing(db, "monitors", "protocol", "TEXT NOT NULL DEFAULT 'http'");
      addColumnIfMissing(db, "monitors", "target", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "monitors", "headers_json", "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(db, "monitors", "assertions_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumnIfMissing(db, "monitors", "failure_threshold", "INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing(db, "monitors", "recovery_threshold", "INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing(db, "monitors", "slo_target_pct", "REAL NOT NULL DEFAULT 99.9");
      addColumnIfMissing(db, "monitors", "tags_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumnIfMissing(db, "monitors", "region", "TEXT NOT NULL DEFAULT 'eu-west-1'");
      addColumnIfMissing(db, "monitors", "updated_at", "TEXT NOT NULL DEFAULT ''");
      db.exec("UPDATE monitors SET target = url WHERE target = '';");
      db.exec("UPDATE monitors SET updated_at = created_at WHERE updated_at = '';");

      addColumnIfMissing(db, "checks", "protocol", "TEXT NOT NULL DEFAULT 'http'");
      addColumnIfMissing(db, "checks", "region", "TEXT NOT NULL DEFAULT 'eu-west-1'");
      addColumnIfMissing(db, "checks", "tls_days_remaining", "INTEGER");
      addColumnIfMissing(db, "checks", "assertion_results_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumnIfMissing(db, "checks", "suppressed_by_maintenance", "INTEGER NOT NULL DEFAULT 0");
    },
  },
  {
    version: 3,
    name: "rbac_api_keys_audit",
    up: (db) => {
      addColumnIfMissing(db, "users", "role", "TEXT NOT NULL DEFAULT 'owner'");
      db.exec(`
        CREATE TABLE IF NOT EXISTS api_keys (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          key_hash TEXT UNIQUE NOT NULL,
          scopes_json TEXT NOT NULL,
          last_used_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

        CREATE TABLE IF NOT EXISTS revoked_tokens (
          jti TEXT PRIMARY KEY,
          expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor TEXT NOT NULL,
          action TEXT NOT NULL,
          resource TEXT NOT NULL,
          resource_id TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_user_time ON audit_logs(user_id, created_at DESC);
      `);
    },
  },
  {
    version: 4,
    name: "incidents_timeline_postmortems",
    up: (db) => {
      addColumnIfMissing(db, "incidents", "severity", "TEXT NOT NULL DEFAULT 'sev2'");
      addColumnIfMissing(db, "incidents", "assigned_to", "TEXT");
      addColumnIfMissing(db, "incidents", "escalation_level", "INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing(db, "incidents", "root_cause", "TEXT");
      addColumnIfMissing(db, "incidents", "impact_summary", "TEXT");
      addColumnIfMissing(db, "incidents", "postmortem_md", "TEXT");

      db.exec(`
        CREATE TABLE IF NOT EXISTS incident_events (
          id TEXT PRIMARY KEY,
          incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          actor TEXT NOT NULL,
          message TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_incident_events_inc ON incident_events(incident_id, created_at ASC);
      `);
    },
  },
  {
    version: 5,
    name: "webhooks_dlq_maintenance_escalation_statuspage",
    up: (db) => {
      addColumnIfMissing(
        db,
        "webhooks",
        "event_types_json",
        "TEXT NOT NULL DEFAULT '[\"incident.opened\",\"incident.resolved\",\"incident.escalated\"]'",
      );

      db.exec(`
        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          event TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          next_retry_at TEXT,
          last_status_code INTEGER,
          last_error TEXT,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_deliveries_status_retry ON webhook_deliveries(status, next_retry_at);
        CREATE INDEX IF NOT EXISTS idx_deliveries_user_time ON webhook_deliveries(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS maintenance_windows (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          monitor_ids_json TEXT NOT NULL DEFAULT '[]',
          starts_at TEXT NOT NULL,
          ends_at TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT 'Scheduled maintenance',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_maintenance_user_window ON maintenance_windows(user_id, starts_at, ends_at);

        CREATE TABLE IF NOT EXISTS escalation_policies (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          steps_json TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS status_pages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          slug TEXT UNIQUE NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          monitor_ids_json TEXT NOT NULL DEFAULT '[]',
          is_public INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
];

export function runMigrations(db: DatabaseSync): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare("SELECT version FROM schema_migrations")
    .all() as unknown as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  let count = 0;
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN;");
    try {
      migration.up(db);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      db.exec("COMMIT;");
      count += 1;
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
  }
  return count;
}

export function getSchemaVersion(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT MAX(version) AS v FROM schema_migrations")
    .get() as unknown as { v: number | null } | undefined;
  return row?.v ?? 0;
}
