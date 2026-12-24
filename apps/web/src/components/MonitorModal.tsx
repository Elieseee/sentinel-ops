import { useState } from "react";
import { X } from "lucide-react";
import type { CreateMonitorInput, MonitorProtocol } from "@sentinel-ops/shared";

interface MonitorModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: CreateMonitorInput) => void;
}

export function MonitorModal({ open, onClose, onSubmit }: MonitorModalProps) {
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<MonitorProtocol>("http");
  const [target, setTarget] = useState("https://");
  const [sloTargetPct, setSloTargetPct] = useState(99.9);
  const [failureThreshold, setFailureThreshold] = useState(2);
  const [tagsText, setTagsText] = useState("api, production");

  if (!open) return null;

  function handleProtocolChange(p: MonitorProtocol) {
    setProtocol(p);
    if (p === "http") setTarget("https://api.example.com/health");
    else if (p === "tcp") setTarget("db.internal:5432");
    else if (p === "dns") setTarget("api.example.com");
    else setTarget("api.example.com:443");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !target.trim()) return;
    onSubmit({
      name: name.trim(),
      protocol,
      target: target.trim(),
      url: target.trim(),
      sloTargetPct,
      failureThreshold,
      tags: tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setName("");
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-monitor-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id="create-monitor-title">New Monitor</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="form-grid">
          <label>
            Name
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Payments API" />
          </label>
          <label>
            Protocol
            <select value={protocol} onChange={(e) => handleProtocolChange(e.target.value as MonitorProtocol)}>
              <option value="http">HTTP / HTTPS</option>
              <option value="tcp">TCP Socket</option>
              <option value="dns">DNS Resolution</option>
              <option value="tls">TLS Certificate</option>
            </select>
          </label>
          <label className="span-2">
            Target ({protocol === "tcp" ? "host:port" : protocol === "http" ? "https://..." : "hostname"})
            <input required value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
          <label>
            SLO Target (%)
            <input type="number" step="0.01" min="50" max="99.99" value={sloTargetPct} onChange={(e) => setSloTargetPct(Number(e.target.value))} />
          </label>
          <label>
            Failure Threshold (Anti-flap)
            <input type="number" min="1" max="10" value={failureThreshold} onChange={(e) => setFailureThreshold(Number(e.target.value))} />
          </label>
          <label className="span-2">
            Tags (comma-separated)
            <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
          </label>
          <div className="modal-actions span-2">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary">Create Monitor</button>
          </div>
        </form>
      </div>
    </div>
  );
}
