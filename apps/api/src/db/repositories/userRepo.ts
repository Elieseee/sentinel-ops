import { randomUUID } from "node:crypto";
import type { AuthUser, UserRole } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  password_hash: string;
  created_at: string;
}

export class UserRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(email: string, name: string, passwordHash: string, role: UserRole = "owner"): AuthUser {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const normalized = email.trim().toLowerCase();
    this.db
      .prepare(
        "INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, normalized, name.trim(), role, passwordHash, createdAt);
    return { id, email: normalized, name: name.trim(), role, createdAt };
  }

  findByEmail(email: string): (AuthUser & { passwordHash: string }) | null {
    const row = this.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email.trim().toLowerCase()) as unknown as UserRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role ?? "owner",
      createdAt: row.created_at,
      passwordHash: row.password_hash,
    };
  }

  findById(id: string): AuthUser | null {
    const row = this.db
      .prepare("SELECT id, email, name, role, created_at FROM users WHERE id = ?")
      .get(id) as unknown as Omit<UserRow, "password_hash"> | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role ?? "owner",
      createdAt: row.created_at,
    };
  }

  listAll(): AuthUser[] {
    const rows = this.db
      .prepare("SELECT id, email, name, role, created_at FROM users ORDER BY created_at DESC")
      .all() as unknown as Array<Omit<UserRow, "password_hash">>;
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role ?? "owner",
      createdAt: r.created_at,
    }));
  }

  updateRole(id: string, role: UserRole): AuthUser | null {
    const res = this.db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
    if (res.changes === 0) return null;
    return this.findById(id);
  }

  revokeToken(jti: string, expiresAt: number): void {
    if (!jti) return;
    this.db
      .prepare("INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)")
      .run(jti, expiresAt);
  }

  isTokenRevoked(jti: string): boolean {
    if (!jti) return false;
    const row = this.db
      .prepare("SELECT jti FROM revoked_tokens WHERE jti = ?")
      .get(jti) as unknown as { jti: string } | undefined;
    return Boolean(row);
  }
}
