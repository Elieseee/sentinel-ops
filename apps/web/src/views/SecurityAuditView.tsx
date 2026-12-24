import { useState } from "react";
import { Copy, KeyRound, Shield, Trash2 } from "lucide-react";
import { ALL_API_KEY_SCOPES, type ApiKeyRecord, type ApiKeyScope, type AuditLogEntry } from "@sentinel-ops/shared";

interface SecurityAuditViewProps {
  apiKeys: ApiKeyRecord[];
  auditLogs: AuditLogEntry[];
  onCreateKey: (name: string, scopes: ApiKeyScope[]) => { record: ApiKeyRecord; preview: string };
  onRevokeKey: (id: string) => void;
}

const RBAC_MATRIX: Array<{ role: string; desc: string }> = [
  { role: "owner", desc: "Full access including API keys, audit logs, status pages, and workspace control." },
  { role: "admin", desc: "Manage monitors, incidents, webhooks, maintenance, and API keys." },
  { role: "responder", desc: "Read fleet, acknowledge/resolve incidents, add notes, generate post-mortems." },
  { role: "viewer", desc: "Read-only access to dashboards, monitors, incidents, and webhook metadata." },
];

export function SecurityAuditView({ apiKeys, auditLogs, onCreateKey, onRevokeKey }: SecurityAuditViewProps) {
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>(["monitors:read", "incidents:read"]);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState("");

  function toggleScope(scope: ApiKeyScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!keyName.trim() || selectedScopes.length === 0) return;
    const { preview } = onCreateKey(keyName.trim(), selectedScopes);
    setRevealed(preview);
    setKeyName("");
  }

  const filteredLogs = actionFilter.trim()
    ? auditLogs.filter((l) => l.action.toLowerCase().includes(actionFilter.trim().toLowerCase()))
    : auditLogs;

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>Security, RBAC &amp; Audit Log</h1>
          <p className="subtitle">Scoped SHA-256 hashed API keys, role permissions matrix, and immutable action trail.</p>
        </div>
      </header>

      <div className="two-col-even">
        <section className="card">
          <div className="card-head">
            <h2><KeyRound size={15} /> Scoped API Keys</h2>
          </div>
          <form onSubmit={handleCreate} className="stack-sm">
            <input
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key label (e.g. Terraform Monitor Sync)"
            />
            <div className="scope-grid">
              {ALL_API_KEY_SCOPES.map((s) => (
                <label key={s} className="scope-check">
                  <input type="checkbox" checked={selectedScopes.includes(s)} onChange={() => toggleScope(s)} />
                  <span className="mono">{s}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="btn-primary-sm">Generate Scoped Key</button>
          </form>

          {revealed && (
            <div className="reveal-box">
              <div className="mono-dim">Shown once (demo preview only — store in env vault):</div>
              <div className="reveal-row">
                <code>{revealed}</code>
                <button className="btn-xs" onClick={() => void navigator.clipboard.writeText(revealed)}>
                  <Copy size={12} /> Copy
                </button>
              </div>
            </div>
          )}

          <div className="mini-list">
            {apiKeys.map((k) => (
              <div key={k.id} className="mini-row">
                <div>
                  <div className="mini-title">
                    {k.name} {k.revokedAt && <span className="status-pill st-down">REVOKED</span>}
                  </div>
                  <div className="mono-dim">{k.prefix}… · {k.scopes.join(", ")}</div>
                </div>
                {!k.revokedAt && (
                  <button className="btn-xs danger" onClick={() => onRevokeKey(k.id)} title="Revoke key">
                    <Trash2 size={12} /> Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2><Shield size={15} /> RBAC Permission Matrix</h2>
          </div>
          <div className="stack-sm">
            {RBAC_MATRIX.map((r) => (
              <div key={r.role} className="rbac-row">
                <span className="proto-pill">{r.role.toUpperCase()}</span>
                <span className="muted">{r.desc}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Immutable Audit Log</h2>
          <input
            className="filter-input"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action…"
          />
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Resource</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td className="mono-dim">{new Date(log.createdAt).toLocaleTimeString()}</td>
                  <td>{log.actor}</td>
                  <td className="mono">{log.action}</td>
                  <td className="mono-dim">{log.resource}{log.resourceId ? ` (${log.resourceId.length > 20 ? `${log.resourceId.slice(0, 16)}…` : log.resourceId})` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
