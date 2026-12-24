import { useEffect, useState } from "react";
import { RotateCcw, Send, Trash2, Zap } from "lucide-react";
import type { WebhookDelivery, WebhookTarget } from "@sentinel-ops/shared";

interface WebhooksViewProps {
  webhooks: WebhookTarget[];
  deliveries: WebhookDelivery[];
  onAddWebhook: (name: string, url: string, secretLen: number) => void;
  onDeleteWebhook: (id: string) => void;
  onTestDelivery: (webhookId: string, failToDlq: boolean) => void;
  onReplay: (deliveryId: string) => void;
}

async function computeHmacHex(keyText: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(keyText), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function WebhooksView({
  webhooks,
  deliveries,
  onAddWebhook,
  onDeleteWebhook,
  onTestDelivery,
  onReplay,
}: WebhooksViewProps) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://hooks.example.com/ops");
  const [keyInput, setKeyInput] = useState("sentinel-signing-demo");
  const [payload, setPayload] = useState('{"event":"incident.opened","monitor":"Edge API Gateway"}');
  const [signature, setSignature] = useState("");

  useEffect(() => {
    let active = true;
    const ts = "2026-12-24T20:00:00Z";
    void computeHmacHex(keyInput || "demo", `${ts}.${payload}`).then((hex) => {
      if (active) setSignature(`sha256=${hex}`);
    });
    return () => { active = false; };
  }, [keyInput, payload]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !url.trim().startsWith("http")) return;
    onAddWebhook(name.trim(), url.trim(), keyInput.length);
    setName("");
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>Webhooks &amp; Dead-Letter Queue</h1>
          <p className="subtitle">Persistent delivery queue with exponential backoff, DLQ replay, and HMAC-SHA256 verification.</p>
        </div>
      </header>

      <div className="two-col-even">
        <section className="card">
          <h2>Registered Endpoints</h2>
          <form onSubmit={handleSubmit} className="inline-form compact">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Endpoint name" required />
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." required />
            <button type="submit" className="btn-primary-sm">Add</button>
          </form>
          <div className="mini-list">
            {webhooks.map((w) => (
              <div key={w.id} className="mini-row">
                <div>
                  <div className="mini-title">{w.name}</div>
                  <div className="mono-dim">{w.url} · {w.secretPreview}</div>
                </div>
                <div className="row-actions">
                  <button className="btn-xs" onClick={() => onTestDelivery(w.id, false)} title="Send test delivery"><Send size={12} /> Test</button>
                  <button className="btn-xs danger" onClick={() => onTestDelivery(w.id, true)} title="Simulate DLQ failure"><Zap size={12} /> Fail→DLQ</button>
                  <button className="btn-xs danger" onClick={() => onDeleteWebhook(w.id)}><Trash2 size={12} /></button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2>Live HMAC-SHA256 Inspector (Web Crypto)</h2>
          <div className="stack-sm">
            <label>
              Signing Key (client-side only)
              <input value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
            </label>
            <label>
              JSON Payload
              <textarea rows={3} value={payload} onChange={(e) => setPayload(e.target.value)} />
            </label>
            <div className="sig-box">
              <div className="mono-dim">X-Sentinel-Signature-256</div>
              <code>{signature}</code>
            </div>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Delivery Queue &amp; Dead-Letter Queue (DLQ)</h2>
          <span className="mono-dim">{deliveries.filter((d) => d.status === "dead_letter").length} in DLQ</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Event</th>
                <th>Endpoint</th>
                <th>Attempts</th>
                <th>HTTP / Error</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td><span className={`status-pill st-${d.status === "delivered" ? "up" : d.status === "dead_letter" ? "down" : "degraded"}`}>{d.status.toUpperCase()}</span></td>
                  <td className="mono">{d.event}</td>
                  <td>{d.webhookName}</td>
                  <td className="num">{d.attempts}/{d.maxAttempts}</td>
                  <td className="mono-dim">{d.lastStatusCode ?? "—"} {d.lastError ? `· ${d.lastError}` : ""}</td>
                  <td>
                    {d.status !== "delivered" ? (
                      <button className="btn-xs" onClick={() => onReplay(d.id)}>
                        <RotateCcw size={12} /> Replay
                      </button>
                    ) : (
                      <span className="mono-dim">Done</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
