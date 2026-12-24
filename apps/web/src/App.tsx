import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiKeyScope, CreateMonitorInput, IncidentStatus } from "@sentinel-ops/shared";
import { CommandPalette, type PaletteItem } from "./components/CommandPalette";
import { MonitorModal } from "./components/MonitorModal";
import { Sidebar, type NavView } from "./components/Sidebar";
import { DemoEngine } from "./data/demoEngine";
import { ApiDocsView } from "./views/ApiDocsView";
import { IncidentsView } from "./views/IncidentsView";
import { MonitorsView } from "./views/MonitorsView";
import { OverviewView } from "./views/OverviewView";
import { SecurityAuditView } from "./views/SecurityAuditView";
import { SloMaintenanceView } from "./views/SloMaintenanceView";
import { StatusPageView } from "./views/StatusPageView";
import { WebhooksView } from "./views/WebhooksView";

export function App() {
  const engineRef = useRef(new DemoEngine());
  const [view, setView] = useState<NavView>("overview");
  const [version, setVersion] = useState(0);
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const timer = setInterval(() => {
      engineRef.current.tick();
      bump();
    }, 4500);
    return () => clearInterval(timer);
  }, [bump]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const engine = engineRef.current;
  const overview = useMemo(() => engine.getOverview(), [engine, version]);
  const incidents = useMemo(() => engine.listIncidents(), [engine, version]);
  const webhooks = useMemo(() => engine.listWebhooks(), [engine, version]);
  const deliveries = useMemo(() => engine.listDeliveries(), [engine, version]);
  const maintenances = useMemo(() => engine.listMaintenances(), [engine, version]);
  const escalations = useMemo(() => engine.listEscalations(), [engine, version]);
  const apiKeys = useMemo(() => engine.listApiKeys(), [engine, version]);
  const auditLogs = useMemo(() => engine.listAuditLogs(), [engine, version]);
  const statusSnapshot = useMemo(() => engine.getPublicStatusSnapshot(), [engine, version]);

  const paletteItems: PaletteItem[] = useMemo(() => {
    const views: Array<[NavView, string]> = [
      ["overview", "Overview Dashboard"],
      ["monitors", "Monitors & Probes"],
      ["incidents", "Incidents & Post-Mortems"],
      ["webhooks", "Webhooks & DLQ"],
      ["slo", "SLO & Maintenance"],
      ["status", "Public Status Page"],
      ["security", "Security & Audit Log"],
      ["docs", "API & CLI Docs"],
    ];
    return [
      ...views.map(([id, label]) => ({
        id: `nav-${id}`,
        group: "VIEW",
        label,
        run: () => setView(id),
      })),
      {
        id: "act-new-monitor",
        group: "ACTION",
        label: "Create New Monitor",
        run: () => setModalOpen(true),
      },
      ...overview.monitors.map((m) => ({
        id: `mon-${m.id}`,
        group: "MONITOR",
        label: m.name,
        hint: `${m.protocol.toUpperCase()} · ${m.status}`,
        run: () => {
          setSelectedMonitorId(m.id);
          setView("monitors");
        },
      })),
    ];
  }, [overview.monitors]);

  function handleAddMonitor(input: CreateMonitorInput) {
    engine.addMonitor(input);
    bump();
  }

  function handleProbe(id: string, fail: boolean) {
    engine.simulateProbe(id, fail);
    bump();
  }

  function handleUpdateIncident(id: string, status: IncidentStatus) {
    engine.updateIncidentStatus(id, status);
    bump();
  }

  function handleCreateKey(name: string, scopes: ApiKeyScope[]) {
    const created = engine.createApiKey(name, scopes);
    bump();
    return created;
  }

  return (
    <div className="app-layout">
      <Sidebar
        view={view}
        onSelect={setView}
        openIncidents={overview.openIncidents}
        dlqCount={overview.deadLetterCount}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <main className="main-content">
        {view === "overview" && (
          <OverviewView
            overview={overview}
            stream={engine.getStream()}
            onOpenNew={() => setModalOpen(true)}
            onProbe={handleProbe}
            onInspectMonitor={(id) => {
              setSelectedMonitorId(id);
              setView("monitors");
            }}
            onOpenIncidents={() => setView("incidents")}
          />
        )}

        {view === "monitors" && (
          <MonitorsView
            monitors={overview.monitors}
            selectedId={selectedMonitorId}
            onSelect={setSelectedMonitorId}
            onOpenNew={() => setModalOpen(true)}
            onToggle={(id) => { engine.toggleMonitor(id); bump(); }}
            onProbe={handleProbe}
            onDelete={(id) => { engine.deleteMonitor(id); bump(); }}
          />
        )}

        {view === "incidents" && (
          <IncidentsView
            incidents={incidents}
            getEvents={(id) => engine.listIncidentEvents(id)}
            onUpdateStatus={handleUpdateIncident}
            onAddNote={(id, msg) => { engine.addIncidentNote(id, msg); bump(); }}
            onGeneratePostMortem={(id) => { const r = engine.buildPostMortem(id); bump(); return r; }}
          />
        )}

        {view === "webhooks" && (
          <WebhooksView
            webhooks={webhooks}
            deliveries={deliveries}
            onAddWebhook={(name, url, len) => { engine.addWebhook(name, url, len); bump(); }}
            onDeleteWebhook={(id) => { engine.deleteWebhook(id); bump(); }}
            onTestDelivery={(id, fail) => { engine.simulateWebhookDelivery(id, fail); bump(); }}
            onReplay={(id) => { engine.replayDelivery(id); bump(); }}
          />
        )}

        {view === "slo" && (
          <SloMaintenanceView
            monitors={overview.monitors}
            maintenances={maintenances}
            escalations={escalations}
            onAddMaintenance={(name, ids, hours, reason) => { engine.addMaintenance(name, ids, hours, reason); bump(); }}
            onDeleteMaintenance={(id) => { engine.deleteMaintenance(id); bump(); }}
          />
        )}

        {view === "status" && <StatusPageView snapshot={statusSnapshot} />}

        {view === "security" && (
          <SecurityAuditView
            apiKeys={apiKeys}
            auditLogs={auditLogs}
            onCreateKey={handleCreateKey}
            onRevokeKey={(id) => { engine.revokeApiKey(id); bump(); }}
          />
        )}

        {view === "docs" && <ApiDocsView />}
      </main>

      <MonitorModal open={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleAddMonitor} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />
    </div>
  );
}
