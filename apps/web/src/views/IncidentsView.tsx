import { useMemo, useState } from "react";
import { CheckCircle2, Copy, Download, FileText, Send } from "lucide-react";
import type { Incident, IncidentEvent, IncidentSeverity, IncidentStatus, PostMortemReport } from "@sentinel-ops/shared";

interface IncidentsViewProps {
  incidents: Incident[];
  getEvents: (id: string) => IncidentEvent[];
  onUpdateStatus: (id: string, status: IncidentStatus) => void;
  onAddNote: (id: string, note: string) => void;
  onGeneratePostMortem: (id: string) => PostMortemReport | null;
}

export function IncidentsView({
  incidents,
  getEvents,
  onUpdateStatus,
  onAddNote,
  onGeneratePostMortem,
}: IncidentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | "all">("all");
  const [sevFilter, setSevFilter] = useState<IncidentSeverity | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(incidents[0]?.id ?? null);
  const [noteText, setNoteText] = useState("");
  const [copied, setCopied] = useState(false);

  const filtered = useMemo(
    () =>
      incidents.filter((i) => {
        if (statusFilter !== "all" && i.status !== statusFilter) return false;
        if (sevFilter !== "all" && i.severity !== sevFilter) return false;
        return true;
      }),
    [incidents, statusFilter, sevFilter],
  );

  const active = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;
  const events = active ? getEvents(active.id) : [];

  function handleNoteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!active || !noteText.trim()) return;
    onAddNote(active.id, noteText.trim());
    setNoteText("");
  }

  function handleCopyMd(md: string) {
    void navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownloadMd(inc: Incident, md: string) {
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postmortem-${inc.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>Incidents &amp; Post-Mortems</h1>
          <p className="subtitle">Manage active outages, log responder notes, and export structured Markdown post-mortems.</p>
        </div>
      </header>

      <div className="toolbar">
        <div className="pill-group">
          {(["all", "open", "acknowledged", "resolved"] as const).map((s) => (
            <button key={s} className={`filter-pill ${statusFilter === s ? "active" : ""}`} onClick={() => setStatusFilter(s)}>
              {s.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="pill-group">
          {(["all", "sev1", "sev2", "sev3"] as const).map((s) => (
            <button key={s} className={`filter-pill ${sevFilter === s ? "active" : ""}`} onClick={() => setSevFilter(s)}>
              {s.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="split-pane">
        <div className="card list-pane">
          {filtered.map((inc) => (
            <button key={inc.id} className={`list-item ${active?.id === inc.id ? "active" : ""}`} onClick={() => setSelectedId(inc.id)}>
              <div>
                <div className="list-item-title">
                  <span className={`sev-pill sev-${inc.severity}`}>{inc.severity.toUpperCase()}</span> {inc.title}
                </div>
                <div className="mono-dim">{inc.monitorName} · {new Date(inc.startedAt).toLocaleString()}</div>
              </div>
              <span className={`status-pill st-${inc.status === "resolved" ? "up" : inc.status === "acknowledged" ? "degraded" : "down"}`}>
                {inc.status.toUpperCase()}
              </span>
            </button>
          ))}
          {filtered.length === 0 && <div className="empty-state">No incidents match the selected filters.</div>}
        </div>

        <div className="card detail-pane">
          {!active ? (
            <div className="empty-state">Select an incident to view timeline and post-mortem.</div>
          ) : (
            <div className="detail-stack">
              <div className="detail-head">
                <div>
                  <div className="title-row">
                    <span className={`sev-pill sev-${active.severity}`}>{active.severity.toUpperCase()}</span>
                    <h2>{active.title}</h2>
                  </div>
                  <div className="mono-dim">{active.error}</div>
                </div>
                <div className="row-actions">
                  {active.status === "open" && (
                    <button className="btn-xs" onClick={() => onUpdateStatus(active.id, "acknowledged")}>Acknowledge</button>
                  )}
                  {active.status !== "resolved" && (
                    <button className="btn-primary-sm" onClick={() => onUpdateStatus(active.id, "resolved")}>
                      <CheckCircle2 size={13} /> Resolve
                    </button>
                  )}
                  <button className="btn-xs" onClick={() => onGeneratePostMortem(active.id)}>
                    <FileText size={13} /> Generate Post-Mortem
                  </button>
                </div>
              </div>

              <div>
                <div className="section-label">Chronological Timeline</div>
                <div className="timeline">
                  {events.map((ev) => (
                    <div key={ev.id} className="timeline-row">
                      <span className="mono-dim">{new Date(ev.createdAt).toLocaleTimeString()}</span>
                      <span className="proto-pill">{ev.kind.toUpperCase()}</span>
                      <span><strong>{ev.actor}</strong> — {ev.message}</span>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleNoteSubmit} className="inline-form">
                <input
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Add responder note to timeline…"
                />
                <button type="submit" className="btn-primary-sm"><Send size={13} /> Add Note</button>
              </form>

              {active.postmortemMd && (
                <div className="pm-card">
                  <div className="card-head">
                    <h3>Generated Post-Mortem (Markdown)</h3>
                    <div className="row-actions">
                      <button className="btn-xs" onClick={() => handleCopyMd(active.postmortemMd!)}>
                        <Copy size={12} /> {copied ? "Copied!" : "Copy"}
                      </button>
                      <button className="btn-xs" onClick={() => handleDownloadMd(active, active.postmortemMd!)}>
                        <Download size={12} /> Download .md
                      </button>
                    </div>
                  </div>
                  <pre className="code-block">{active.postmortemMd}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
