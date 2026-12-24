import { createApp } from "./app.js";
import { executeMonitorCheck } from "./prober.js";

const app = createApp();
const port = await app.start();
console.log(`SentinelOps API listening on http://localhost:${port}`);

// Background monitoring scheduler
const interval = setInterval(() => {
  const monitors = app.db.listAllEnabledMonitors();
  for (const monitor of monitors) {
    void executeMonitorCheck(app.db, app.sse, monitor);
  }
}, app.config.probeIntervalMs);

function shutdown(): void {
  clearInterval(interval);
  void app.close().then(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
