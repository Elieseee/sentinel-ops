import { describe, expect, it } from "vitest";
import { DemoEngine } from "../apps/web/src/data/demoEngine.js";

describe("web DemoEngine", () => {
  it("seeds 6 multi-protocol monitors, incidents, DLQ webhook, escalation, and status page", () => {
    const engine = new DemoEngine();
    const overview = engine.getOverview();
    expect(overview.totalMonitors).toBe(6);
    expect(overview.deadLetterCount).toBe(1);
    expect(engine.listWebhooks()).toHaveLength(2);
    expect(engine.listEscalations()).toHaveLength(1);

    const status = engine.getPublicStatusSnapshot();
    expect(status.overallStatus).toBe("operational");
    expect(status.components).toHaveLength(6);
    expect(status.components[0].dailyBuckets).toHaveLength(90);
  });

  it("supports monitor add, tick, pause/resume, and delete lifecycle", () => {
    const engine = new DemoEngine();
    engine.addMonitor({ name: "Search API", protocol: "http", target: "https://search.example.com" });
    expect(engine.getOverview().totalMonitors).toBe(7);

    const added = engine.getOverview().monitors[0];
    engine.tick();
    engine.toggleMonitor(added.id);
    expect(engine.getOverview().monitors.find((m) => m.id === added.id)?.status).toBe("paused");
    engine.deleteMonitor(added.id);
    expect(engine.getOverview().totalMonitors).toBe(6);
  });

  it("simulates outage -> incident -> note -> postmortem -> recovery", () => {
    const engine = new DemoEngine();
    const mon = engine.getOverview().monitors[0];
    engine.simulateProbe(mon.id, true);
    const inc = engine.listIncidents("open")[0];
    expect(inc).toBeDefined();

    engine.addIncidentNote(inc.id, "Rolling back release");
    const pm = engine.buildPostMortem(inc.id);
    expect(pm?.markdown).toContain("Rolling back release");

    engine.updateIncidentStatus(inc.id, "acknowledged");
    expect(engine.listIncidents("acknowledged")).toHaveLength(1);

    engine.simulateProbe(mon.id, false);
    expect(engine.listIncidents("open")).toHaveLength(0);
  });

  it("suppresses failures during active maintenance window", () => {
    const engine = new DemoEngine();
    const mon = engine.getOverview().monitors[0];
    engine.addMaintenance("Planned Cutover", [mon.id], 2, "Migration");
    engine.simulateProbe(mon.id, true);
    expect(engine.listIncidents("open")).toHaveLength(0);
    const winId = engine.listMaintenances()[0].id;
    engine.deleteMaintenance(winId);
  });

  it("simulates webhook DLQ failure and replays back to delivered", () => {
    const engine = new DemoEngine();
    const wh = engine.listWebhooks()[0];
    engine.simulateWebhookDelivery(wh.id, true);
    const dlqItem = engine.listDeliveries().find((d) => d.status === "dead_letter")!;
    engine.replayDelivery(dlqItem.id);
    expect(engine.listDeliveries().find((d) => d.id === dlqItem.id)?.status).toBe("delivered");
  });

  it("creates and revokes scoped API keys with audit log entries", () => {
    const engine = new DemoEngine();
    const { record, preview } = engine.createApiKey("CI Key", ["monitors:read"]);
    expect(preview.startsWith("sop_live_")).toBe(true);
    engine.revokeApiKey(record.id);
    expect(engine.listApiKeys().find((k) => k.id === record.id)?.revokedAt).not.toBeNull();
    expect(engine.listAuditLogs().some((a) => a.action === "api_key.revoked")).toBe(true);
  });
});
