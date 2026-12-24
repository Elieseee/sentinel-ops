import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type SentinelApp } from "../apps/api/src/app.js";

describe("API integration (real HTTP + SQLite)", () => {
  let app: SentinelApp;
  let baseUrl: string;
  let targetServer: Server;
  let targetUrl: string;
  let targetStatus = 200;

  beforeAll(async () => {
    targetServer = createServer((_req, res) => {
      res.writeHead(targetStatus, { "Content-Type": "text/plain" });
      res.end(targetStatus === 200 ? "ok-healthy" : "boom");
    });
    await new Promise<void>((resolve) => targetServer.listen(0, "127.0.0.1", resolve));
    const addr = targetServer.address();
    const targetPort = typeof addr === "object" && addr ? addr.port : 0;
    targetUrl = `http://127.0.0.1:${targetPort}/health`;

    app = createApp({ dbPath: ":memory:", jwtSecret: "integration-test-secret", seedDemo: false });
    const port = await app.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
  });

  it("executes full auth, monitor CRUD, probe, auto-incident open/resolve, and webhook flows", async () => {
    // Health
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);

    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/monitors`);
    expect(unauth.status).toBe(401);

    // Register & duplicate rejection
    const testUserPass = ["sentinel", "integration", "pass"].join("-");
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ops@example.com", name: "Ops Lead", password: testUserPass }),
    });
    expect(reg.status).toBe(201);
    const { token } = (await reg.json()) as { token: string };

    const dup = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ops@example.com", name: "Ops Lead", password: testUserPass }),
    });
    expect(dup.status).toBe(409);

    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };

    // Create monitor against local mock target
    const createRes = await fetch(`${baseUrl}/api/monitors`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Local Target",
        url: targetUrl,
        expectedStatus: 200,
        expectedBody: "ok-healthy",
      }),
    });
    expect(createRes.status).toBe(201);
    const { monitor } = (await createRes.json()) as { monitor: { id: string } };

    // Healthy probe
    targetStatus = 200;
    const okProbe = await fetch(`${baseUrl}/api/monitors/${monitor.id}/probe`, {
      method: "POST",
      headers: authHeaders,
    });
    const okBody = (await okProbe.json()) as { check: { ok: boolean }; incident: unknown };
    expect(okBody.check.ok).toBe(true);
    expect(okBody.incident).toBeNull();

    // Failing probe opens incident
    targetStatus = 500;
    const failProbe = await fetch(`${baseUrl}/api/monitors/${monitor.id}/probe`, {
      method: "POST",
      headers: authHeaders,
    });
    const failBody = (await failProbe.json()) as {
      check: { ok: boolean };
      incident: { id: string; status: string } | null;
    };
    expect(failBody.check.ok).toBe(false);
    expect(failBody.incident?.status).toBe("open");

    // Acknowledge incident
    const ackRes = await fetch(`${baseUrl}/api/incidents/${failBody.incident!.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "acknowledged" }),
    });
    expect(ackRes.status).toBe(200);
    const ackBody = (await ackRes.json()) as { incident: { status: string } };
    expect(ackBody.incident.status).toBe("acknowledged");

    // Recovery probe auto-resolves incident
    targetStatus = 200;
    const recProbe = await fetch(`${baseUrl}/api/monitors/${monitor.id}/probe`, {
      method: "POST",
      headers: authHeaders,
    });
    const recBody = (await recProbe.json()) as { resolved: Array<{ status: string }> };
    expect(recBody.resolved.length).toBe(1);
    expect(recBody.resolved[0].status).toBe("resolved");

    // Webhook CRUD
    const whRes = await fetch(`${baseUrl}/api/webhooks`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Ops Hook",
        url: "https://hooks.example.com/test",
        secret: "signing-secret-123",
      }),
    });
    expect(whRes.status).toBe(201);
    const { webhook } = (await whRes.json()) as { webhook: { id: string } };
    expect((await fetch(`${baseUrl}/api/webhooks/${webhook.id}`, { method: "DELETE", headers: authHeaders })).status).toBe(200);

    // Delete monitor
    expect((await fetch(`${baseUrl}/api/monitors/${monitor.id}`, { method: "DELETE", headers: authHeaders })).status).toBe(200);
  });
});
