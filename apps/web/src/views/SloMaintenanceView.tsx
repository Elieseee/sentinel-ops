import { useState } from "react";
import { CalendarClock, Trash2 } from "lucide-react";
import type { EscalationPolicy, MaintenanceWindow, MonitorWithStats } from "@sentinel-ops/shared";
import { SloBadge } from "../components/SloBadge";

interface SloMaintenanceViewProps {
  monitors: MonitorWithStats[];
  maintenances: MaintenanceWindow[];
  escalations: EscalationPolicy[];
  onAddMaintenance: (name: string, monitorIds: string[], hours: number, reason: string) => void;
  onDeleteMaintenance: (id: string) => void;
}

export function SloMaintenanceView({
  monitors,
  maintenances,
  escalations,
  onAddMaintenance,
  onDeleteMaintenance,
}: SloMaintenanceViewProps) {
  const [name, setName] = useState("");
  const [hours, setHours] = useState(2);
  const [reason, setReason] = useState("Scheduled deployment & DB migration");
  const [targetId, setTargetId] = useState<string>("all");

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onAddMaintenance(name.trim(), targetId === "all" ? [] : [targetId], hours, reason.trim());
    setName("");
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1>SLO Budgets, Maintenance &amp; Escalation</h1>
          <p className="subtitle">Track error budget burn rates, suppress alerts during planned work, and inspect escalation tiers.</p>
        </div>
      </header>

      <section className="card">
        <h2>Service Level Objectives &amp; Error Budgets</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Target</th>
                <th>Current</th>
                <th>Error Budget</th>
                <th>Burn Rate</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {monitors.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td className="num">{m.slo.targetPct.toFixed(2)}%</td>
                  <td className="num">{m.slo.currentPct.toFixed(2)}%</td>
                  <td className="num">{m.slo.errorBudgetRemainingPct}% left</td>
                  <td className="num">{m.slo.burnRate.toFixed(2)}×</td>
                  <td><SloBadge slo={m.slo} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="two-col-even">
        <section className="card">
          <div className="card-head">
            <h2><CalendarClock size={15} /> Maintenance Windows</h2>
          </div>
          <form onSubmit={handleCreate} className="form-grid">
            <label>
              Window Name
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="API Blue/Green Cutover" />
            </label>
            <label>
              Scope
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                <option value="all">All Monitors</option>
                {monitors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label>
              Duration (hours)
              <input type="number" min="1" max="24" value={hours} onChange={(e) => setHours(Number(e.target.value))} />
            </label>
            <label>
              Reason
              <input value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="span-2">
              <button type="submit" className="btn-primary-sm">Start Maintenance Window</button>
            </div>
          </form>

          <div className="mini-list">
            {maintenances.map((w) => {
              const active = Date.parse(w.startsAt) <= Date.now() && Date.parse(w.endsAt) >= Date.now();
              return (
                <div key={w.id} className="mini-row">
                  <div>
                    <div className="mini-title">
                      {w.name} {active && <span className="status-pill st-maintenance">ACTIVE</span>}
                    </div>
                    <div className="mono-dim">{w.reason} · until {new Date(w.endsAt).toLocaleTimeString()}</div>
                  </div>
                  <button className="btn-xs danger" onClick={() => onDeleteMaintenance(w.id)}><Trash2 size={12} /></button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2>Escalation Policies</h2>
          <div className="stack-sm">
            {escalations.map((pol) => (
              <div key={pol.id} className="policy-card">
                <div className="title-row">
                  <h3>{pol.name}</h3>
                  {pol.isDefault && <span className="pill pill-emerald">DEFAULT</span>}
                </div>
                <div className="timeline">
                  {pol.steps.map((st, idx) => (
                    <div key={idx} className="timeline-row">
                      <span className="mono-dim">+{st.delayMinutes}m</span>
                      <span className="proto-pill">{st.channel.toUpperCase()}</span>
                      <span>{st.target}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
