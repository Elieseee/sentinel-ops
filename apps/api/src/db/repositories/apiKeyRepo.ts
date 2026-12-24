import { randomUUID } from "node:crypto";
import type { ApiKeyRecord, ApiKeyScope, UserRole } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface ApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  key_hash: string;
  scopes_json: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface JoinedApiKeyRow extends ApiKeyRow {
  user_email: string;
  user_name: string;
  user_role: UserRole;
}

function mapKey(row: ApiKeyRow): ApiKeyRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    prefix: row.prefix,
    scopes: parseJson<ApiKeyScope[]>(row.scopes_json, []),
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

export class ApiKeyRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(
    userId: string,
    name: string,
    prefix: string,
    keyHash: string,
    scopes: readonly ApiKeyScope[],
  ): ApiKeyRecord {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO api_keys (id, user_id, name, prefix, key_hash, scopes_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, name.trim(), prefix, keyHash, JSON.stringify(scopes), createdAt);
    return {
      id,
      userId,
      name: name.trim(),
      prefix,
      scopes: [...scopes],
      lastUsedAt: null,
      revokedAt: null,
      createdAt,
    };
  }

  findActiveByHash(keyHash: string): {
    key: ApiKeyRecord;
    user: { id: string; email: string; name: string; role: UserRole };
  } | null {
    const row = this.db
      .prepare(
        `SELECT k.*, u.email AS user_email, u.name AS user_name, u.role AS user_role
         FROM api_keys k
         JOIN users u ON u.id = k.user_id
         WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
      )
      .get(keyHash) as unknown as JoinedApiKeyRow | undefined;
    if (!row) return null;
    return {
      key: mapKey(row),
      user: {
        id: row.user_id,
        email: row.user_email,
        name: row.user_name,
        role: row.user_role ?? "owner",
      },
    };
  }

  list(userId: string): ApiKeyRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as ApiKeyRow[];
    return rows.map(mapKey);
  }

  revoke(userId: string, keyId: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
      .run(now, keyId, userId);
    return res.changes > 0;
  }

  touchLastUsed(keyId: string): void {
    this.db
      .prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
      .run(new Date().toISOString(), keyId);
  }
}
