import { api } from "../api.js";
import { useAsync } from "../hooks.js";
import { fmtHrs, fmtNum, fmtPct, fmtX } from "../format.js";
import { Alert, FigureImage, Loader, PageHeader, Section, Table } from "../components/ui.jsx";

const COLUMNS = [
  { key: "assigned_agent", label: "Agent" },
  { key: "total_tickets", label: "Total Tickets", align: "right" },
  { key: "escalated_tickets", label: "Escalated", align: "right" },
  { key: "actual_esc_rate", label: "Actual Esc. Rate", align: "right", render: (v) => fmtPct(v, 2) },
  { key: "expected_esc_rate", label: "Expected Esc. Rate", align: "right", render: (v) => fmtPct(v, 2) },
  { key: "actual_vs_expected_ratio", label: "Actual / Expected", align: "right", render: fmtX },
  { key: "avoidable_esc_rate", label: "Avoidable Esc. Rate", align: "right", render: (v) => fmtPct(v, 2) },
  { key: "reopen_rate", label: "Reopen Rate", align: "right", render: (v) => fmtPct(v, 2) },
  { key: "non_esc_median_close_hrs", label: "Non-Esc. Median Close", align: "right", render: (v) => fmtHrs(v) },
  { key: "fcr_rate", label: "FCR Rate", align: "right", render: (v) => fmtPct(v, 2) },
  { key: "mean_csat", label: "Mean CSAT", align: "right", render: (v) => fmtNum(v, 2) },
];

export default function AgentQuality() {
  const state = useAsync(api.agents, []);

  return (
    <>
      <PageHeader title="🧑‍💻 Fair Agent Benchmarking & The Karan Check">
        Resolves Meera's belief that <em>'some agents close in a few hours, so it can be done fast'</em>. Case-mix
        adjusted analysis exposes the critical trade-off between <strong>speed</strong> and <strong>quality</strong>.
      </PageHeader>

      <Loader state={state}>
        {(data) => (
          <>
            {data.scorecard.length > 0 && <Table columns={COLUMNS} rows={data.scorecard} />}

            <Section title="Visualizing the Speed vs. Reopen Trade-Off (The Karan Check)">
              <FigureImage
                url={data.figure_url}
                fallback="ℹ️ Agent benchmarking chart will be generated when pipeline executes."
              />
            </Section>
          </>
        )}
      </Loader>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <Alert kind="warning">
          ⚠️ <strong>The Karan B Diagnostic</strong>: Karan appears to be the top performer on raw speed with a{" "}
          <strong>9.62h median resolution</strong> (fastest on the team). However, his{" "}
          <strong>reopen rate is 29.49%</strong> (highest on team, peer avg is 18%). He is rushing tickets to closure
          without resolving client root causes, creating secondary inbound volume.
        </Alert>
        <Alert kind="error">
          🚨 <strong>The Rahul T Diagnostic</strong>: Rahul has an actual escalation rate of <strong>58.62%</strong>{" "}
          against an expected rate of <strong>32.66%</strong> (<strong>1.79x expected ratio</strong>). 61.8% of his
          escalations are avoidable. Rahul requires coaching on internal troubleshooting.
        </Alert>
      </div>
    </>
  );
}
