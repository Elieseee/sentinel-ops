import { createApp } from "./app.js";

const app = createApp();
const port = await app.start();
app.logger.info("server_started", { port, schemaVersion: app.db.schemaVersion() });

app.scheduler.start(2000);
app.webhookWorker.start(app.config.webhookIntervalMs);
app.escalationWorker.start(15_000);

function shutdown(): void {
  app.logger.info("server_stopping");
  void app.close().then(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
