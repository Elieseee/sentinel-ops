import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { buildAndSavePostMortem } from "../apps/api/src/services/postmortemService.js";

describe("postmortemService", () => {
  it("returns null for unknown incident", () => {
    const db = new SentinelDb(":memory:");
    const user = db.users.create("pm@sentinel.dev", "PM", hashPassword(["pm", "pass", "123"].join("-")));
    expect(buildAndSavePostMortem(db, user.id, "nonexistent", "ops")).toBeNull();
    db.close();
  });

  it("persists generated post-mortem report, timeline event, and audit entry", () => {
    const db = new SentinelDb(":memory:");
    const user = db.users.create("pm2@sentinel.dev", "PM2", hashPassword(["pm", "pass", "123"].join("-")));
    const mon = db.monitors.create(user.id, { name: "Checkout", protocol: "http", target: "https://pay.example.com" });
    db.checks.record({ monitorId: mon.id, ok: false, statusCode: 503, latencyMs: 320, error: "Expected 200, got 503" });
    const inc = db.incidents.openIfNeeded(mon, "HTTP 503")!;
    db.incidents.addEvent(inc.id, "note", "oncall", "Restarted worker pool");

    const report = buildAndSavePostMortem(db, user.id, inc.id, "oncall");
    expect(report).not.toBeNull();
    expect(report?.markdown).toContain("Restarted worker pool");

    const saved = db.incidents.getById(user.id, inc.id);
    expect(saved?.postmortemMd).toBe(report?.markdown);
    expect(saved?.rootCause).toBeTruthy();
    expect(db.audit.list(user.id, { action: "incident.postmortem.generated" })).toHaveLength(1);
    db.close();
  });
});
