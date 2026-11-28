import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import Sidebar, { NAV_ITEMS } from "./components/Sidebar.jsx";
import { Alert, Spinner } from "./components/ui.jsx";
import TriageGate from "./pages/TriageGate.jsx";
import HistoricalQuality from "./pages/HistoricalQuality.jsx";
import Cockpit from "./pages/Cockpit.jsx";
import AgentQuality from "./pages/AgentQuality.jsx";
import DataRefresh from "./pages/DataRefresh.jsx";

export default function App() {
  const [view, setView] = useState("triage");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);

  const refreshMeta = useCallback(
    () =>
      api
        .meta()
        .then((m) => {
          setMeta(m);
          setMetaError(null);
        })
        .catch((e) => setMetaError(e.message)),
    []
  );

  useEffect(() => {
    refreshMeta();
  }, [refreshMeta]);

  const current = NAV_ITEMS.find((n) => n.id === view);

  return (
    <div className="min-h-screen">
      <Sidebar view={view} onChange={setView} meta={meta} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="lg:pl-80">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button
            type="button"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
          >
            ☰ Menu
          </button>
          <span className="truncate text-sm font-semibold text-ink">{current?.label}</span>
        </div>

        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
          {metaError && (
            <div className="mb-6">
              <Alert kind="error" title="Cannot reach the RideOps API">
                {metaError}. Make sure the FastAPI backend is running (<code>uvicorn backend.main:app --port 8000</code>).
              </Alert>
            </div>
          )}
          {!meta && !metaError && <Spinner label="Connecting to API…" />}
          {meta && view === "triage" && <TriageGate meta={meta} />}
          {meta && view === "historical" && <HistoricalQuality />}
          {meta && view === "cockpit" && <Cockpit />}
          {meta && view === "agents" && <AgentQuality />}
          {meta && view === "data" && <DataRefresh onDatasetChanged={refreshMeta} />}
        </main>
      </div>
    </div>
  );
}
