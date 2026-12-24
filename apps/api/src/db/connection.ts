import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "./migrations.js";

export class DbConnection {
  readonly raw: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.raw = new DatabaseSync(dbPath);
    this.raw.exec("PRAGMA foreign_keys = ON;");
    this.raw.exec("PRAGMA busy_timeout = 5000;");
    if (dbPath !== ":memory:") {
      this.raw.exec("PRAGMA journal_mode = WAL;");
    }
    runMigrations(this.raw);
  }

  transaction<T>(fn: () => T): T {
    this.raw.exec("BEGIN;");
    try {
      const result = fn();
      this.raw.exec("COMMIT;");
      return result;
    } catch (err) {
      this.raw.exec("ROLLBACK;");
      throw err;
    }
  }

  close(): void {
    this.raw.close();
  }
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
