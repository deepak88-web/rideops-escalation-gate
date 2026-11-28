import { fmtInt } from "../format.js";

export const NAV_ITEMS = [
  { id: "triage", label: "🎯 L1 Agent: Live Triage Gate" },
  { id: "historical", label: "🔍 Historical Escalation Quality" },
  { id: "cockpit", label: "📊 Operations & Backlog Cockpit" },
  { id: "agents", label: "🧑‍💻 Agent Quality & The Karan Check" },
  { id: "data", label: "📁 Data Refresh & CSV Upload" },
];

function StatusRow({ label, children }) {
  return (
    <li className="text-xs leading-5 text-slate-600">
      <span className="font-semibold text-slate-800">{label}: </span>
      {children}
    </li>
  );
}

const Code = ({ children }) => (
  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">{children}</code>
);

export default function Sidebar({ view, onChange, meta, open, onClose }) {
  const models = meta?.models;
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-80 flex-col overflow-y-auto border-r border-slate-200 bg-white p-5 transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Navigation"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-xl text-white">🛡️</span>
          <div>
            <div className="text-lg font-bold leading-tight text-ink">RideOps Gate v0</div>
            <div className="text-xs text-slate-500">Predictive Escalation Gate & Operations Cockpit</div>
          </div>
        </div>

        <nav className="mt-6" aria-label="Navigation Mode">
          <div className="field-label">Navigation Mode</div>
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = item.id === view;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(item.id);
                      onClose();
                    }}
                    aria-current={active ? "page" : undefined}
                    className={`w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                      active ? "bg-brand-600 text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <hr className="my-5 border-slate-200" />

        <div className="field-label">System Architecture & Models</div>
        {meta ? (
          <ul className="space-y-2">
            <StatusRow label="Live Triage Gate">
              <Code>{models.live_gate_ready ? "Ready" : "Unavailable"}</Code>
            </StatusRow>
            <StatusRow label="Live Cutoff Threshold">
              <Code>{models.live_threshold}</Code>
            </StatusRow>
            <StatusRow label="Live Gate Sep Holdout">
              <Code>ROC-AUC: 0.646 | PR-AUC: 0.928</Code>{" "}
              <em>(vs Category Baseline: 0.635 / 0.916; ~87% base rate)</em>
            </StatusRow>
            <StatusRow label="Historical Quality Model">
              <Code>{models.historical_ready ? "Ready" : "Unavailable"}</Code>
            </StatusRow>
            <StatusRow label="Historical Sep Holdout">
              <Code>ROC-AUC: 0.546 | PR-AUC: 0.638</Code> <em>(vs Category Baseline: 0.429 / 0.567)</em>
            </StatusRow>
            <StatusRow label="Active Tickets Loaded">
              <Code>{fmtInt(meta.active_tickets)}</Code>
            </StatusRow>
          </ul>
        ) : (
          <p className="text-xs text-slate-500">Connecting to API…</p>
        )}
      </aside>
    </>
  );
}
