import { describe, expect, it } from "vitest";
import { SentinelDb } from "../apps/api/src/db/index.js";
import { hashPassword } from "../apps/api/src/security/auth.js";
import { SseBroker } from "../apps/api/src/sse.js";
import { EscalationWorker } from "../apps/api/src/workers/escalationWorker.js";

describe("EscalationWorker", () => {
  it("escalates unacknowledged incidents according to policy step delays", () => {
    const db = new SentinelDb(":memory:");
    const sse = new SseBroker();
    const user = db.users.create("esc@sentinel.dev", "Esc", hashPassword(["esc", "pass", "123"].join("-")));
    const mon = db.monitors.create(user.id, { name: "Billing API", protocol: "http", target: "https://bill.example.com" });
    db.escalations.create(
      user.id,
      "Default",
      [
        { delayMinutes: 0, target: "oncall-primary", channel: "oncall" },
        { delayMinutes: 10, target: "lead-sre", channel: "email" },
      ],
      true,
    );
    db.webhooks.create(user.id, "Escalation Hook", "https://hooks.example.com/esc", ["key", "1234", "5678"].join("-"), ["incident.escalated"]);

    const incident = db.incidents.openIfNeeded(mon, "HTTP 500")!;
    const worker = new EscalationWorker(db, sse);
    const startMs = Date.parse(incident.startedAt);

    expect(worker.evaluate(startMs + 1000)).toBe(1);
    expect(db.incidents.getById(user.id, incident.id)?.escalationLevel).toBe(1);

    // Not yet 10 minutes elapsed
    expect(worker.evaluate(startMs + 5 * 60_000)).toBe(0);

    // Past 10 minutes -> level 2
    expect(worker.evaluate(startMs + 11 * 60_000)).toBe(1);
    expect(db.incidents.getById(user.id, incident.id)?.escalationLevel).toBe(2);

    const events = db.incidents.listEvents(incident.id);
    expect(events.filter((e) => e.kind === "escalated")).toHaveLength(2);
    expect(db.webhooks.listDeliveries(user.id)).toHaveLength(2);
    db.close();
  });
});
