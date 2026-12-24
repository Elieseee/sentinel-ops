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

function numEnv(override: number | undefined, envVal: string | undefined, fallback: number): number {
  if (override !== undefined) return override;
  const parsed = Number(envVal);
  return envVal !== undefined && Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: numEnv(overrides.port, process.env.PORT, 4000),
    dbPath: overrides.dbPath ?? process.env.DB_PATH ?? "./data/sentinel.db",
    jwtSecret: overrides.jwtSecret ?? process.env.JWT_SECRET ?? randomBytes(32).toString("hex"),
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? "*",
    probeIntervalMs: numEnv(overrides.probeIntervalMs, process.env.PROBE_INTERVAL_MS, 30000),
    webhookIntervalMs: numEnv(overrides.webhookIntervalMs, process.env.WEBHOOK_INTERVAL_MS, 5000),
    rateLimitPerMin: numEnv(overrides.rateLimitPerMin, process.env.RATE_LIMIT_PER_MIN, 300),
    staticDir:
      overrides.staticDir !== undefined ? overrides.staticDir : (process.env.STATIC_DIR ?? null),
    seedDemo: overrides.seedDemo ?? process.env.SEED_DEMO === "true",
  };
}
