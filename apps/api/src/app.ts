import { createServer, type Server } from "node:http";
import { loadConfig, type AppConfig } from "./config.js";
import { SentinelDb } from "./db/index.js";
import type { RouteDef } from "./http/context.js";
import { HttpRouter } from "./http/router.js";
import { apiKeyRoutes } from "./http/routes/apiKeyRoutes.js";
import { auditRoutes } from "./http/routes/auditRoutes.js";
import { authRoutes } from "./http/routes/authRoutes.js";
import { escalationRoutes } from "./http/routes/escalationRoutes.js";
import { healthRoutes } from "./http/routes/healthRoutes.js";
import { incidentRoutes } from "./http/routes/incidentRoutes.js";
import { maintenanceRoutes } from "./http/routes/maintenanceRoutes.js";
import { monitorRoutes } from "./http/routes/monitorRoutes.js";
import { overviewRoutes } from "./http/routes/overviewRoutes.js";
import { statusPageRoutes } from "./http/routes/statusPageRoutes.js";
import { webhookRoutes } from "./http/routes/webhookRoutes.js";
import { Logger } from "./observability/logger.js";
import { MetricsRegistry } from "./observability/metrics.js";
import { SseBroker } from "./sse.js";
import { EscalationWorker } from "./workers/escalationWorker.js";
import { ProbeScheduler } from "./workers/probeScheduler.js";
import { WebhookWorker } from "./workers/webhookWorker.js";

const ALL_ROUTES: RouteDef[] = [
  ...healthRoutes,
  ...authRoutes,
  ...apiKeyRoutes,
  ...overviewRoutes,
  ...monitorRoutes,
  ...incidentRoutes,
  ...webhookRoutes,
  ...maintenanceRoutes,
  ...escalationRoutes,
  ...statusPageRoutes,
  ...auditRoutes,
];

export interface SentinelApp {
  server: Server;
  db: SentinelDb;
  sse: SseBroker;
  metrics: MetricsRegistry;
  logger: Logger;
  webhookWorker: WebhookWorker;
  scheduler: ProbeScheduler;
  escalationWorker: EscalationWorker;
  config: AppConfig;
  start: (port?: number) => Promise<number>;
  close: () => Promise<void>;
}

export function createApp(overrides: Partial<AppConfig> = {}): SentinelApp {
  const config = loadConfig(overrides);
  const db = new SentinelDb(config.dbPath);
  const sse = new SseBroker();
  const metrics = new MetricsRegistry();
  const logger = new Logger();
  const webhookWorker = new WebhookWorker(db, { metrics });
  const scheduler = new ProbeScheduler(db, sse, { metrics, webhookWorker });
  const escalationWorker = new EscalationWorker(db, sse, webhookWorker);

  if (config.seedDemo) db.seedDemoData();

  const router = new HttpRouter(ALL_ROUTES, {
    config,
    db,
    sse,
    metrics,
    logger,
    webhookWorker,
  });

  const server = createServer((req, res) => {
    void router.handle(req, res);
  });

  return {
    server,
    db,
    sse,
    metrics,
    logger,
    webhookWorker,
    scheduler,
    escalationWorker,
    config,
    start: (port = config.port) =>
      new Promise<number>((resolvePort) => {
        server.listen(port, () => {
          const addr = server.address();
          resolvePort(typeof addr === "object" && addr ? addr.port : port);
        });
      }),
    close: () =>
      new Promise<void>((resolveClose) => {
        scheduler.stop();
        webhookWorker.stop();
        escalationWorker.stop();
        sse.closeAll();
        server.close(() => {
          db.close();
          resolveClose();
        });
      }),
  };
}
