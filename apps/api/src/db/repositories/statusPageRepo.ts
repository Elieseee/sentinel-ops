import { randomUUID } from "node:crypto";
import type { StatusPage } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface StatusPageRow {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  description: string;
  monitor_ids_json: string;
  is_public: number;
  created_at: string;
  updated_at: string;
}

function mapPage(row: StatusPageRow): StatusPage {
  return {
    id: row.id,
    userId: row.user_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    monitorIds: parseJson<string[]>(row.monitor_ids_json, []),
    isPublic: Boolean(row.is_public),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class StatusPageRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(
    userId: string,
    input: { slug: string; title: string; description: string; monitorIds: string[]; isPublic: boolean },
  ): StatusPage {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO status_pages
         (id, user_id, slug, title, description, monitor_ids_json, is_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        userId,
        input.slug.trim().toLowerCase(),
        input.title.trim(),
        input.description.trim(),
        JSON.stringify(input.monitorIds),
        input.isPublic ? 1 : 0,
        now,
        now,
      );
    return this.getBySlug(input.slug.trim().toLowerCase())!;
  }

  list(userId: string): StatusPage[] {
    const rows = this.db
      .prepare("SELECT * FROM status_pages WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as StatusPageRow[];
    return rows.map(mapPage);
  }

  getById(userId: string, id: string): StatusPage | null {
    const row = this.db
      .prepare("SELECT * FROM status_pages WHERE id = ? AND user_id = ?")
      .get(id, userId) as unknown as StatusPageRow | undefined;
    return row ? mapPage(row) : null;
  }

  getBySlug(slug: string): StatusPage | null {
    const row = this.db
      .prepare("SELECT * FROM status_pages WHERE slug = ?")
      .get(slug.trim().toLowerCase()) as unknown as StatusPageRow | undefined;
    return row ? mapPage(row) : null;
  }

  update(
    userId: string,
    id: string,
    patch: Partial<{ title: string; description: string; monitorIds: string[]; isPublic: boolean }>,
  ): StatusPage | null {
    const existing = this.getById(userId, id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE status_pages
         SET title = ?, description = ?, monitor_ids_json = ?, is_public = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.title ?? existing.title,
        patch.description ?? existing.description,
        JSON.stringify(patch.monitorIds ?? existing.monitorIds),
        patch.isPublic !== undefined ? (patch.isPublic ? 1 : 0) : existing.isPublic ? 1 : 0,
        now,
        id,
        userId,
      );
    return this.getById(userId, id);
  }

  delete(userId: string, id: string): boolean {
    const res = this.db
      .prepare("DELETE FROM status_pages WHERE id = ? AND user_id = ?")
      .run(id, userId);
    return res.changes > 0;
  }
}
