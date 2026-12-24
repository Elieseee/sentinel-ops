import { randomBytes } from "node:crypto";

export interface AppConfig {
  port: number;
  dbPath: string;
  jwtSecret: string;
  corsOrigin: string;
  probeIntervalMs: number;
  webhookIntervalMs: number;
  rateLimitPerMin: number;
  staticDir: string | null;
  seedDemo: boolean;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: overrides.port ?? Number(process.env.PORT ?? 4000),
    dbPath: overrides.dbPath ?? process.env.DB_PATH ?? "./data/sentinel.db",
    jwtSecret:
      overrides.jwtSecret ?? process.env.JWT_SECRET ?? randomBytes(32).toString("hex"),
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? "*",
    probeIntervalMs: overrides.probeIntervalMs ?? Number(process.env.PROBE_INTERVAL_MS ?? 30000),
    webhookIntervalMs: overrides.webhookIntervalMs ?? Number(process.env.WEBHOOK_INTERVAL_MS ?? 5000),
    rateLimitPerMin: overrides.rateLimitPerMin ?? Number(process.env.RATE_LIMIT_PER_MIN ?? 300),
    staticDir:
      overrides.staticDir !== undefined ? overrides.staticDir : (process.env.STATIC_DIR ?? null),
    seedDemo: overrides.seedDemo ?? process.env.SEED_DEMO === "true",
  };
}
