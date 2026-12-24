import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { getSchemaVersion, runMigrations } from "../apps/api/src/db/migrations.js";
import { DbConnection } from "../apps/api/src/db/connection.js";

describe("SQLite migrations", () => {
  it("applies all 5 migrations cleanly on a fresh database", () => {
    const db = new DatabaseSync(":memory:");
    const applied = runMigrations(db);
    expect(applied).toBe(5);
    expect(getSchemaVersion(db)).toBe(5);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as Array<{ name: string }>;
    const names = tables.map((t) => t.name);
    expect(names).toContain("schema_migrations");
    expect(names).toContain("users");
    expect(names).toContain("monitors");
    expect(names).toContain("checks");
    expect(names).toContain("incidents");
    expect(names).toContain("incident_events");
    expect(names).toContain("webhooks");
    expect(names).toContain("webhook_deliveries");
    expect(names).toContain("maintenance_windows");
    expect(names).toContain("escalation_policies");
    expect(names).toContain("status_pages");
    expect(names).toContain("api_keys");
    expect(names).toContain("revoked_tokens");
    expect(names).toContain("audit_logs");
    db.close();
  });

  it("is idempotent when re-run on an already migrated database", () => {
    const db = new DatabaseSync(":memory:");
    expect(runMigrations(db)).toBe(5);
    expect(runMigrations(db)).toBe(0);
    expect(getSchemaVersion(db)).toBe(5);
    db.close();
  });

  it("upgrades an existing v1 schema preserving rows and populating v2 columns", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE monitors (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, method TEXT NOT NULL DEFAULT 'GET', interval_sec INTEGER NOT NULL DEFAULT 30, timeout_ms INTEGER NOT NULL DEFAULT 5000, expected_status INTEGER NOT NULL DEFAULT 200, expected_body TEXT, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      CREATE TABLE checks (id TEXT PRIMARY KEY, monitor_id TEXT NOT NULL, ok INTEGER NOT NULL, status_code INTEGER, latency_ms INTEGER NOT NULL, error TEXT, checked_at TEXT NOT NULL);
      CREATE TABLE incidents (id TEXT PRIMARY KEY, monitor_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL, title TEXT NOT NULL, error TEXT NOT NULL, started_at TEXT NOT NULL, acknowledged_at TEXT, resolved_at TEXT);
      CREATE TABLE webhooks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      INSERT INTO users VALUES ('u1', 'legacy@sentinel.dev', 'Legacy', 'salt:hash', '2026-01-01T00:00:00Z');
      INSERT INTO monitors VALUES ('m1', 'u1', 'Old API', 'https://old.example.com', 'GET', 30, 5000, 200, NULL, 1, '2026-01-01T00:00:00Z');
    `);
    expect(runMigrations(db)).toBe(5);
    const mon = db.prepare("SELECT target, protocol, updated_at, slo_target_pct FROM monitors WHERE id = 'm1'").get() as {
      target: string;
      protocol: string;
      updated_at: string;
      slo_target_pct: number;
    };
    expect(mon.target).toBe("https://old.example.com");
    expect(mon.protocol).toBe("http");
    expect(mon.updated_at).toBe("2026-01-01T00:00:00Z");
    expect(mon.slo_target_pct).toBe(99.9);
    db.close();
  });

  it("rolls back DbConnection transactions cleanly on error", () => {
    const conn = new DbConnection(":memory:");
    expect(() =>
      conn.transaction(() => {
        conn.raw
          .prepare("INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run("u1", "tx@sentinel.dev", "TX", "owner", "s:h", "2026-01-01T00:00:00Z");
        throw new Error("boom");
      }),
    ).toThrow("boom");
    const count = (conn.raw.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
    expect(count).toBe(0);
    conn.close();
  });
});
