import { randomUUID } from "node:crypto";
import type { EscalationPolicy, EscalationStep } from "@sentinel-ops/shared";
import type { DatabaseSync } from "node:sqlite";
import { parseJson } from "../connection.js";

interface EscalationRow {
  id: string;
  user_id: string;
  name: string;
  steps_json: string;
  is_default: number;
  created_at: string;
}

function mapPolicy(row: EscalationRow): EscalationPolicy {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    steps: parseJson<EscalationStep[]>(row.steps_json, []),
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
  };
}

export class EscalationRepo {
  constructor(private readonly db: DatabaseSync) {}

  create(
    userId: string,
    name: string,
    steps: EscalationStep[],
    isDefault = false,
  ): EscalationPolicy {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    if (isDefault) {
      this.db.prepare("UPDATE escalation_policies SET is_default = 0 WHERE user_id = ?").run(userId);
    }
    this.db
      .prepare(
        `INSERT INTO escalation_policies (id, user_id, name, steps_json, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, userId, name.trim(), JSON.stringify(steps), isDefault ? 1 : 0, createdAt);
    return { id, userId, name: name.trim(), steps, isDefault, createdAt };
  }

  list(userId: string): EscalationPolicy[] {
    const rows = this.db
      .prepare("SELECT * FROM escalation_policies WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as unknown as EscalationRow[];
    return rows.map(mapPolicy);
  }

  getDefaultForUser(userId: string): EscalationPolicy | null {
    const row = this.db
      .prepare(
        "SELECT * FROM escalation_policies WHERE user_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1",
      )
      .get(userId) as unknown as EscalationRow | undefined;
    return row ? mapPolicy(row) : null;
  }

  delete(userId: string, policyId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM escalation_policies WHERE id = ? AND user_id = ?")
      .run(policyId, userId);
    return res.changes > 0;
  }
}
