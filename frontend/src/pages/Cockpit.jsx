import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api.js";
import { useAsync } from "../hooks.js";
import { fmtDateTime, fmtFrac, fmtInt, fmtNum, fmtPct } from "../format.js";
import {
  Alert,
  Card,
  ChipFilter,
  Loader,
  Metric,
  MetricGrid,
  PageHeader,
  Section,
  Table,
} from "../components/ui.jsx";

const OPEN_TICKET_COLUMNS = [
  { key: "ticket_id", label: "Ticket" },
  { key: "priority", label: "Priority" },
  { key: "category", label: "Category" },
  { key: "client_name", label: "Client" },
  { key: "client_tier", label: "Tier" },
  { key: "assigned_agent", label: "Agent" },
  { key: "status", label: "Status" },
  { key: "open_age_hrs", label: "Open Age (hrs)", align: "right", render: (v) => fmtNum(v, 1) },
  { key: "age_band", label: "Age Band" },
  { key: "is_repeat_contact", label: "Repeat", render: (v) => (v ? "Yes" : "No") },
];

const DECISION_COLUMNS = [
  { key: "id", label: "ID", align: "right" },
  { key: "ticket_id", label: "Ticket" },
  { key: "agent_id", label: "Agent" },
  { key: "category", label: "Category" },
  { key: "priority", label: "Priority" },
  { key: "predicted_probability", label: "Predicted Prob.", align: "right", render: (v) => fmtNum(v, 3) },
  { key: "model_recommendation", label: "Model Recommendation", wrap: true },
  { key: "actual_decision", label: "Actual Decision", wrap: true },
  {
    key: "is_override",
    label: "Override",
    render: (v) =>
      v ? (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Override</span>
      ) : (
        <span className="text-slate-400">No</span>
      ),
  },
  { key: "override_reason", label: "Override Reason", wrap: true },
  { key: "known_issue_id", label: "Known Issue" },
  { key: "final_outcome", label: "Final Outcome" },
  { key: "created_at", label: "Logged At", render: fmtDateTime },
];

const CSAT_SPEED_COLUMNS = [
  { key: "csat_score", label: "CSAT Score", align: "right" },
  { key: "median_hours", label: "Median Hours", align: "right", render: (v) => fmtNum(v, 1) },
  { key: "p90_hours", label: "P90 Hours", align: "right", render: (v) => fmtNum(v, 1) },
];

function ChartFrame({ children, height = 300 }) {
  return (
    <Card className="p-3">
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export default function Cockpit() {
  const state = useAsync(api.cockpit, []);

  return (
    <>
      <PageHeader title="📊 Operations, Backlog & Customer Experience Cockpit">
        Executive operational dashboard resolving leadership's core mandate:{" "}
        <em>'Bring open tickets down this quarter without increasing headcount.'</em>
      </PageHeader>

      <Loader state={state}>{(data) => <CockpitBody data={data} />}</Loader>
    </>
  );
}

function CockpitBody({ data }) {
  const { kpis, weekly, queues, ageing, cx, overrides } = data;
  const [prio, setPrio] = useState(ageing.filters.priorities);
  const [cats, setCats] = useState(ageing.filters.categories);
  const [statuses, setStatuses] = useState(ageing.filters.statuses);

  const filtered = ageing.tickets.filter(
    (t) => prio.includes(t.priority) && cats.includes(t.category) && statuses.includes(t.status)
  );

  const penalty =
    cx.escalated_csat != null && cx.non_escalated_csat != null ? cx.escalated_csat - cx.non_escalated_csat : null;

  return (
    <>
      {/* 1. Executive KPI cards */}
      <MetricGrid cols={5}>
        <Metric label="Total Tickets Processed" value={fmtInt(kpis.total_tickets)} />
        <Metric label="Open Backlog (Sep 30)" value={`${kpis.open_backlog} tickets`} delta="+60% since July" tone="bad" />
        <Metric label="Historical Avoidable Rate" value="56.58%" delta="Target: <25%" tone="bad" />
        <Metric label="Eng Handoff Load" value="70.54%" delta="Target: <40%" tone="bad" />
        <Metric label="Repeat Contact Rate" value="24.83%" delta="+9.9% in Sep" tone="bad" />
      </MetricGrid>

      {/* 2. Backlog dynamics */}
      <Section title="📈 Backlog Management Dynamics: Inbound vs. Outbound">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <p className="mb-2 text-sm font-semibold text-slate-700">
              Weekly Tickets Created vs. Finally Closed & Net Backlog Change:
            </p>
            <ChartFrame>
              <BarChart data={weekly} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="week_start" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="created" name="Created" fill="#2563eb" radius={[3, 3, 0, 0]} />
                <Bar dataKey="closed" name="Closed" fill="#10b981" radius={[3, 3, 0, 0]} />
                <Bar dataKey="net_backlog" name="Net backlog" fill="#f59e0b" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartFrame>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">Open Backlog Queue Distribution:</p>
            <div className="space-y-4">
              <Metric
                label="Open in L1 Queue"
                value={`${queues.open_l1} tickets`}
                help="Tickets being diagnosed or awaiting client response"
              />
              <Metric
                label="Open in Engineering Queue"
                value={`${queues.open_engineering} tickets`}
                help="Tickets escalated to Tier 3 engineering"
              />
              <Table
                columns={[
                  { key: "queue", label: "Queue" },
                  { key: "count", label: "Count", align: "right" },
                ]}
                rows={queues.mix}
              />
            </div>
          </div>
        </div>
      </Section>

      {/* 3. Ticket ageing */}
      <Section
        title={`⏱️ Ticket Ageing & Operational Prioritization (${kpis.open_backlog} Open Tickets)`}
        caption="Operational indicators to prioritize stagnant tickets. (Proposed indicators, not contractual SLAs)."
      >
        <MetricGrid cols={4}>
          {ageing.bands.map((b, i) => (
            <Metric
              key={b.band}
              label={b.band}
              value={`${b.count} tickets`}
              delta={i === ageing.bands.length - 1 ? "Critical" : undefined}
              tone="bad"
            />
          ))}
        </MetricGrid>

        <Card className="mt-4">
          <div className="grid gap-5 md:grid-cols-3">
            <ChipFilter label="Priority Filter" options={ageing.filters.priorities} selected={prio} onChange={setPrio} />
            <ChipFilter label="Category Filter" options={ageing.filters.categories} selected={cats} onChange={setCats} />
            <ChipFilter label="Queue Status" options={ageing.filters.statuses} selected={statuses} onChange={setStatuses} />
          </div>
        </Card>

        <p className="mb-2 mt-4 text-xs text-slate-500">
          Showing {filtered.length} of {ageing.tickets.length} open tickets
        </p>
        <Table columns={OPEN_TICKET_COLUMNS} rows={filtered} empty="No open tickets match the current filters." />
      </Section>

      {/* 4. Customer experience */}
      <Section
        title="⭐ Customer Experience (CX) & Quality Guardrails"
        caption="Ensure that aggressive backlog reduction does not degrade resolution quality or satisfaction."
      >
        <MetricGrid cols={4}>
          <Metric label="Average CSAT" value={`${fmtNum(cx.avg_csat)} / 5.0`} delta="+0.2 Target" tone="good" />
          <Metric
            label="CSAT Response Rate"
            value={fmtPct(cx.csat_response_rate)}
            help={`${cx.csat_responses} responses out of ${cx.closed_tickets} closed tickets`}
          />
          <Metric label="Ticket Reopen Rate" value={fmtPct(cx.reopen_rate)} delta="Target: <8%" tone="bad" />
          <Metric
            label="Escalated CSAT Penalty"
            value={`${fmtNum(cx.escalated_csat)} vs ${fmtNum(cx.non_escalated_csat)}`}
            delta={penalty != null ? fmtNum(penalty) : undefined}
            tone="bad"
          />
        </MetricGrid>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">
              Resolution Speed vs. CSAT Rating (Hours to Final Close):
            </p>
            <Table columns={CSAT_SPEED_COLUMNS} rows={cx.speed_vs_csat} />
            <p className="mt-2 text-xs text-slate-500">
              Lower resolution times directly drive higher CSAT ratings (5★ median resolution is 10.8h vs 115.4h for 1★).
            </p>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">CSAT Score Distribution by Escalation Status:</p>
            <ChartFrame height={260}>
              <BarChart data={cx.distribution} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="csat_score" tick={{ fontSize: 11 }} label={{ value: "CSAT score", position: "insideBottom", offset: -2, fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} unit="%" />
                <Tooltip formatter={(v) => `${Number(v).toFixed(1)}%`} />
                <Legend />
                <Bar dataKey="non_escalated" name="Non-Escalated (L1 Only)" fill="#2563eb" radius={[3, 3, 0, 0]} />
                <Bar dataKey="escalated" name="Escalated to Engineering" fill="#ef4444" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartFrame>
          </div>
        </div>
      </Section>

      {/* 5. SQLite override monitoring */}
      <Section title="🛡️ Persistent Override & Decision Monitoring (SQLite Audit Ledger)">
        <Alert kind="info">
          ℹ️ Pre-seeded with 12 late-September calibration records (grounded in tickets_clean.csv) to demonstrate audit
          trail logging, manager override analysis, and schema persistence. New triage decisions from the Live Gate will
          append here in real-time.
        </Alert>

        <div className="mt-4">
          <MetricGrid cols={4}>
            <Metric label="Total Decisions Logged" value={overrides.total_decisions} />
            <Metric label="Manager Overrides" value={overrides.total_overrides} />
            <Metric label="Override Rate" value={fmtFrac(overrides.override_rate)} delta="Target: <20%" tone="bad" />
            <Metric label="Agent-Model Agreement" value={fmtFrac(overrides.agreement_rate)} delta="Target: >80%" tone="good" />
          </MetricGrid>
        </div>

        {overrides.recent.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-sm font-semibold text-slate-700">
              Recent Logged Triage Decisions, Overrides & Known Issue Links:
            </p>
            <Table columns={DECISION_COLUMNS} rows={overrides.recent} />
          </div>
        )}
      </Section>
    </>
  );
}
