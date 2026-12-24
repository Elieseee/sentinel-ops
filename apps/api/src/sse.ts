import type { ServerResponse } from "node:http";
import type { SseEvent } from "@sentinel-ops/shared";

export class SseBroker {
  private readonly clients = new Map<string, Set<ServerResponse>>();

  subscribe(userId: string, res: ServerResponse): () => void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`data: ${JSON.stringify({ type: "ping", payload: {}, timestamp: new Date().toISOString() })}\n\n`);

    let set = this.clients.get(userId);
    if (!set) {
      set = new Set();
      this.clients.set(userId, set);
    }
    set.add(res);

    return () => {
      const bucket = this.clients.get(userId);
      if (bucket) {
        bucket.delete(res);
        if (bucket.size === 0) this.clients.delete(userId);
      }
    };
  }

  broadcast(userId: string, event: SseEvent): void {
    const bucket = this.clients.get(userId);
    if (!bucket) return;
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of bucket) {
      if (!res.writableEnded) {
        res.write(frame);
      }
    }
  }

  clientCount(): number {
    let total = 0;
    for (const bucket of this.clients.values()) {
      total += bucket.size;
    }
    return total;
  }

  closeAll(): void {
    for (const bucket of this.clients.values()) {
      for (const res of bucket) {
        if (!res.writableEnded) res.end();
      }
    }
    this.clients.clear();
  }
}
