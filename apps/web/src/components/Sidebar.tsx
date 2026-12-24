import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarClock,
  Globe,
  LayoutDashboard,
  Search,
  Shield,
  ShieldCheck,
  Webhook,
} from "lucide-react";

export type NavView =
  | "overview"
  | "monitors"
  | "incidents"
  | "webhooks"
  | "slo"
  | "status"
  | "security"
  | "docs";

interface SidebarProps {
  view: NavView;
  onSelect: (v: NavView) => void;
  openIncidents: number;
  dlqCount: number;
  onOpenPalette: () => void;
}

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "monitors", label: "Monitors", icon: Activity },
  { id: "incidents", label: "Incidents", icon: AlertTriangle },
  { id: "webhooks", label: "Webhooks & DLQ", icon: Webhook },
  { id: "slo", label: "SLO & Maintenance", icon: CalendarClock },
  { id: "status", label: "Status Page", icon: Globe },
  { id: "security", label: "Security & Audit", icon: Shield },
  { id: "docs", label: "API & CLI", icon: BookOpen },
];

export function Sidebar({ view, onSelect, openIncidents, dlqCount, onOpenPalette }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div>
        <div className="brand">
          <ShieldCheck size={22} color="#34d399" />
          <div>
            <div className="brand-name">SentinelOps</div>
            <div className="brand-sub">v2.0 · SRE PLATFORM</div>
          </div>
        </div>

        <button className="cmd-trigger" onClick={onOpenPalette} aria-label="Open command palette">
          <span className="cmd-trigger-left">
            <Search size={13} /> Search…
          </span>
          <kbd>Ctrl+K</kbd>
        </button>

        <nav className="nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const badge = id === "incidents" && openIncidents > 0 ? openIncidents : id === "webhooks" && dlqCount > 0 ? dlqCount : 0;
            return (
              <button
                key={id}
                className={`nav-btn ${view === id ? "active" : ""}`}
                onClick={() => onSelect(id)}
              >
                <span className="nav-btn-left">
                  <Icon size={15} />
                  {label}
                </span>
                {badge > 0 && <span className="nav-badge">{badge}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-footer">
        <div className="mode-badge">
          <span className="live-dot" />
          INTERACTIVE DEMO
        </div>
        <p className="footer-note">
          Live client-side engine mirroring the Node 22 SQLite WAL, SSE, &amp; HMAC-SHA256 stack.
        </p>
      </div>
    </aside>
  );
}
