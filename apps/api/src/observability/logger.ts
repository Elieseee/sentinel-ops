export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 99,
};

export class Logger {
  private readonly rank: number;

  constructor(level: LogLevel = (process.env.LOG_LEVEL as LogLevel) ?? "info") {
    this.rank = LEVEL_RANK[level] ?? LEVEL_RANK.info;
  }

  info(msg: string, fields: Record<string, unknown> = {}): void {
    this.emit("info", msg, fields);
  }

  warn(msg: string, fields: Record<string, unknown> = {}): void {
    this.emit("warn", msg, fields);
  }

  error(msg: string, fields: Record<string, unknown> = {}): void {
    this.emit("error", msg, fields);
  }

  private emit(level: Exclude<LogLevel, "silent">, msg: string, fields: Record<string, unknown>): void {
    if (LEVEL_RANK[level] < this.rank) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      msg,
      ...fields,
    };
    const stream = level === "error" ? process.stderr : process.stdout;
    stream.write(JSON.stringify(entry) + "\n");
  }
}
