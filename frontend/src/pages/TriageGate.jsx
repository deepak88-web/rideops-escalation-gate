import { useEffect, useState } from "react";
import { api } from "../api.js";
import {
  Alert,
  Card,
  Collapsible,
  Field,
  Metric,
  PageHeader,
  Section,
  Select,
} from "../components/ui.jsx";

const DEFAULT_OVERRIDE_REASON = "Client VP escalated; requested priority engineering investigation.";

export default function TriageGate({ meta }) {
  const { taxonomy, presets, models } = meta;

  const [presetId, setPresetId] = useState("custom");
  const [ticket, setTicket] = useState({ ...presets[0].ticket });
  const [verdict, setVerdict] = useState(null); // { data, runId }
  const [assessing, setAssessing] = useState(false);
  const [assessError, setAssessError] = useState(null);

  const setField = (key) => (value) => setTicket((t) => ({ ...t, [key]: value }));

  async function runAssessment(t) {
    setAssessing(true);
    setAssessError(null);
    try {
      const data = await api.assess({ ...t, hrs_to_first_response: Number(t.hrs_to_first_response) });
      setVerdict({ data, runId: Date.now() });
    } catch (e) {
      setAssessError(e.message);
    } finally {
      setAssessing(false);
    }
  }

  function onPresetChange(id) {
    setPresetId(id);
    const preset = presets.find((p) => p.id === id);
    const next = { ...preset.ticket };
    setTicket(next);
    if (id === "custom") {
      setVerdict(null);
    } else {
      runAssessment(next); // presets assess immediately, like the original scenario loader
    }
  }

  return (
    <>
      <PageHeader title="🎯 L1 Support Agent: Live Escalation Gate">
        Evaluate incoming support tickets before escalation to prevent unnecessary engineering handoffs. The model
        estimates whether this ticket is an <strong>avoidable escalation / L1-resolvable</strong> or a{" "}
        <strong>legitimate engineering defect</strong> requiring Tier 3 intervention.
      </PageHeader>

      <Select
        label="📋 Load a Pre-configured Ticket Scenario (or edit fields below):"
        value={presetId}
        onChange={onPresetChange}
        options={presets.map((p) => p.id)}
        labels={Object.fromEntries(presets.map((p) => [p.id, p.label]))}
      />

      <Card className="mt-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAssessment(ticket);
          }}
        >
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-4">
              <Select label="Ticket Category" value={ticket.category} onChange={setField("category")} options={taxonomy.categories} />
              <Select label="Priority" value={ticket.priority} onChange={setField("priority")} options={taxonomy.priorities} />
              <Select label="Channel" value={ticket.channel} onChange={setField("channel")} options={taxonomy.channels} />
            </div>
            <div className="space-y-4">
              <Select label="Client Tier" value={ticket.client_tier} onChange={setField("client_tier")} options={taxonomy.client_tiers} />
              <Select label="Assigned L1 Agent" value={ticket.assigned_agent} onChange={setField("assigned_agent")} options={taxonomy.agents} />
              <Select label="Weekday Raised" value={ticket.weekday} onChange={setField("weekday")} options={taxonomy.weekdays} />
            </div>
            <div className="space-y-4">
              <Field label="Hours to First Response">
                <input
                  type="number"
                  className="field-input"
                  min={0}
                  max={72}
                  step={0.5}
                  value={ticket.hrs_to_first_response}
                  onChange={(e) => setField("hrs_to_first_response")(e.target.value)}
                />
              </Field>
              <Field label={`Hour of Day (0-23): ${ticket.hour_of_day}`}>
                <input
                  type="range"
                  className="w-full accent-brand-600"
                  min={0}
                  max={23}
                  value={ticket.hour_of_day}
                  onChange={(e) => setField("hour_of_day")(Number(e.target.value))}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                  checked={ticket.is_repeat_contact}
                  onChange={(e) => setField("is_repeat_contact")(e.target.checked)}
                />
                Repeat Contact within 14 Days?
              </label>
              <Field label="Client Historical Tickets">
                <input
                  type="number"
                  className="field-input"
                  min={0}
                  max={200}
                  value={ticket.client_prior_tickets}
                  onChange={(e) => setField("client_prior_tickets")(Number(e.target.value))}
                />
              </Field>
            </div>
          </div>

          <div className="mt-4">
            <Field label="Ticket Description / Client Message">
              <textarea
                className="field-input"
                rows={3}
                value={ticket.description}
                onChange={(e) => setField("description")(e.target.value)}
              />
            </Field>
          </div>

          <button type="submit" className="btn-primary mt-5 w-full" disabled={assessing}>
            {assessing ? "Assessing…" : "🚀 Assess Escalation Risk with Live Gate"}
          </button>
        </form>
      </Card>

      <KnownIssuesPanel ticket={ticket} />

      {assessError && (
        <div className="mt-6">
          <Alert kind="error" title="Assessment failed">{assessError}</Alert>
        </div>
      )}

      {verdict && <Verdict key={verdict.runId} verdict={verdict.data} ticket={ticket} taxonomy={taxonomy} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Known issues & workaround lookup
// ---------------------------------------------------------------------------
function KnownIssuesPanel({ ticket }) {
  const isExport = ticket.category.toLowerCase().includes("report export");
  const [query, setQuery] = useState(isExport ? "ENG-402" : "");
  const [issues, setIssues] = useState([]);
  const [error, setError] = useState(null);
  const [linked, setLinked] = useState({});

  // Default the search to ENG-402 for report-export tickets (as the original panel did)
  useEffect(() => {
    setQuery(isExport ? "ENG-402" : "");
  }, [isExport]);

  useEffect(() => {
    const timer = setTimeout(() => {
      api
        .knownIssues(query, ticket.category)
        .then((res) => {
          setIssues(res.issues);
          setError(null);
        })
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, ticket.category]);

  async function associate(issue) {
    try {
      const res = await api.associateIssue(issue.issue_id, {
        agent_id: ticket.assigned_agent,
        category: ticket.category,
        priority: ticket.priority,
        client_tier: ticket.client_tier,
      });
      setLinked((l) => ({
        ...l,
        [issue.issue_id]: { ok: true, text: `Ticket associated with ${res.issue_id} (${res.eng_reference})! Decision logged to SQLite (Record ID #${res.record_id}). Send the recommended workaround to client.` },
      }));
    } catch (e) {
      setLinked((l) => ({ ...l, [issue.issue_id]: { ok: false, text: e.message } }));
    }
  }

  return (
    <Section title="🔍 Active Known Issues & Workaround Lookup">
      <Collapsible
        key={String(isExport)}
        defaultOpen={isExport}
        title="Explore Known Issues & Outage Registry (Bypass Duplicate Escalations)"
      >
        <Field label="Search Known Issues by keyword, engineering ID, or status:">
          <input className="field-input" value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>

        {error && <div className="mt-4"><Alert kind="error">{error}</Alert></div>}

        <div className="mt-4 space-y-4">
          {issues.length === 0 && !error && (
            <p className="text-sm text-slate-500">No matching known issues found for this query.</p>
          )}
          {issues.map((issue) => (
            <div key={issue.issue_id} className="rounded-lg border border-slate-200 p-4">
              <div className="text-sm font-semibold text-ink">
                [{issue.issue_id}] {issue.issue_title}{" "}
                <span className="font-normal text-slate-500">
                  (Ref: <code>{issue.eng_reference}</code> | Status: <code>{issue.status}</code>)
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                <li>• <strong>Category:</strong> <code>{issue.category}</code></li>
                <li>• <strong>Description:</strong> {issue.description}</li>
              </ul>
              <div className="mt-3">
                <Alert kind="info">
                  💡 <strong>Recommended Client Workaround:</strong> {issue.workaround}
                </Alert>
              </div>
              <button type="button" className="btn-secondary mt-3" onClick={() => associate(issue)}>
                🔗 Associate Ticket with Issue {issue.issue_id} (Bypass Escalation)
              </button>
              {linked[issue.issue_id] && (
                <div className="mt-3">
                  <Alert kind={linked[issue.issue_id].ok ? "success" : "error"}>
                    {linked[issue.issue_id].ok ? "✅ " : "❌ "}
                    {linked[issue.issue_id].text}
                  </Alert>
                </div>
              )}
            </div>
          ))}
        </div>
      </Collapsible>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Verdict, checklist and decision logging
// ---------------------------------------------------------------------------
function Verdict({ verdict, ticket, taxonomy }) {
  const { probability, threshold, gate_active: gateActive, model_available: available, recommendation, checklist } = verdict;
  const pct = probability != null ? probability * 100 : null;
  const cutoff = Math.round(threshold * 100);

  return (
    <>
      <Section title="Decision Support Verdict">
        {available ? (
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Estimated Avoidable / L1-Resolvable Probability
              </div>
              <div className="mt-1 text-4xl font-bold text-ink">{pct.toFixed(1)}%</div>
              <div className={`mt-1 text-xs font-medium ${gateActive ? "text-red-600" : "text-slate-500"}`}>
                Live Gate Cutoff: {cutoff}%
              </div>
              <div
                className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-valuenow={Math.round(pct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                <div className="absolute inset-y-0 w-0.5 bg-slate-900/60" style={{ left: `${cutoff}%` }} title="Gate cutoff" />
              </div>
            </Card>
            <div className="lg:col-span-2">
              {gateActive ? (
                <Alert kind="warning" title="⚠️ GATE ACTIVATED: L1 TROUBLESHOOTING REQUIRED">
                  This ticket has a <strong>{pct.toFixed(1)}% probability</strong> of being resolvable at Level 1
                  without engineering code changes. Please perform the required diagnostic checks before attempting
                  escalation.
                </Alert>
              ) : (
                <Alert kind="success" title="✅ GATE PASSED: LEGITIMATE DEFECT PROFILE">
                  This ticket has an avoidable probability of <strong>{pct.toFixed(1)}%</strong> (below {cutoff}%
                  threshold). Issue indicates a core code, schema, or infrastructure failure.
                </Alert>
              )}
            </div>
          </div>
        ) : (
          <Alert kind="warning" title="⚠️ Live Triage Model Unavailable">
            Checkpoint file not found at <code>models/live_triage_gate.joblib</code>. Defaulting to standard manual L1
            triage checklist.
          </Alert>
        )}
      </Section>

      <Section title="📋 L1 Diagnostic & Troubleshooting Checklist">
        <Card>
          <ul className="space-y-3">
            {checklist.map((item) => (
              <li key={item}>
                <label className="flex items-start gap-3 text-sm text-slate-700">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600" />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
        </Card>
      </Section>

      <DecisionForm
        ticket={ticket}
        taxonomy={taxonomy}
        probability={probability}
        gateActive={gateActive}
        recommendation={recommendation}
      />
    </>
  );
}

function DecisionForm({ ticket, taxonomy, probability, gateActive, recommendation }) {
  const [ticketId, setTicketId] = useState("");
  const [decision, setDecision] = useState(taxonomy.decision_options[0]);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api.suggestTicketId().then((r) => setTicketId(r.ticket_id)).catch(() => setTicketId("SUP-"));
  }, []);

  const isOverride = decision.includes("Override");

  function onDecisionChange(value) {
    setDecision(value);
    const willOverride = value.includes("Override");
    if (willOverride && !reason.trim()) setReason(DEFAULT_OVERRIDE_REASON);
    if (!willOverride && reason === DEFAULT_OVERRIDE_REASON) setReason("");
  }

  async function submit(e) {
    e.preventDefault();
    setResult(null);
    if (isOverride && !reason.trim()) {
      setResult({ ok: false, text: "Justification reason is required when overriding gate recommendations." });
      return;
    }
    setSaving(true);
    try {
      const res = await api.commitDecision({
        ticket_id: ticketId,
        agent_id: ticket.assigned_agent,
        category: ticket.category,
        priority: ticket.priority,
        client_tier: ticket.client_tier,
        predicted_probability: probability,
        gate_active: gateActive,
        actual_decision: decision,
        override_reason: reason,
      });
      setResult({
        ok: true,
        text: `Decision logged permanently to SQLite! (Record ID #${res.record_id} | Ticket: ${res.ticket_id} | Agent: ${res.agent_id} | Decision: ${res.actual_decision})`,
      });
    } catch (err) {
      setResult({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title="✍️ Record Agent Triage Decision & Manager Override"
      caption="All triage decisions are permanently logged to SQLite for operational monitoring by Meera and Ritika."
    >
      <Card>
        <p className="mb-4 text-xs text-slate-500">
          Gate recommendation: <strong>{recommendation}</strong>
        </p>
        <form onSubmit={submit}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-4">
              <Field label="Ticket ID">
                <input className="field-input" value={ticketId} onChange={(e) => setTicketId(e.target.value)} required />
              </Field>
              <Select
                label="Agent Final Decision"
                value={decision}
                onChange={onDecisionChange}
                options={taxonomy.decision_options}
              />
            </div>
            <Field label="Override Justification (Required if overriding model recommendation)">
              <input className="field-input" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <button type="submit" className="btn-primary mt-5 w-full" disabled={saving}>
            {saving ? "Saving…" : "💾 Commit Decision to Operations Log"}
          </button>
        </form>
        {result && (
          <div className="mt-4">
            <Alert kind={result.ok ? "success" : "error"}>
              {result.ok ? "✅ " : "❌ "}
              {result.text}
            </Alert>
          </div>
        )}
      </Card>
    </Section>
  );
}
