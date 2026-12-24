import type { SentinelDb } from "../db/index.js";
import { executeMonitorCheck, type ProbeDependencies } from "../probing/engine.js";
import type { SseBroker } from "../sse.js";

export class ProbeScheduler {
  private readonly lastRunAt = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = 0;

  constructor(
    private readonly db: SentinelDb,
    private readonly sse: SseBroker,
    private readonly deps: ProbeDependencies = {},
    private readonly maxConcurrency = 8,
  ) {}

  start(tickMs = 2000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, tickMs);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async tick(nowMs = Date.now()): Promise<number> {
    const monitors = this.db.monitors.listAllEnabled();
    const due = monitors.filter((m) => {
      const prev = this.lastRunAt.get(m.id) ?? 0;
      return nowMs - prev >= m.intervalSec * 1000;
    });

    let launched = 0;
    for (const monitor of due) {
      if (this.inFlight >= this.maxConcurrency) break;
      this.lastRunAt.set(monitor.id, nowMs);
      this.inFlight += 1;
      launched += 1;
      void executeMonitorCheck(this.db, this.sse, monitor, this.deps).finally(() => {
        this.inFlight = Math.max(0, this.inFlight - 1);
      });
    }
    return launched;
  }
}
