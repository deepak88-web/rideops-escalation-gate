import { api } from "../api.js";
import { useAsync } from "../hooks.js";
import { fmtNum, fmtPct } from "../format.js";
import { Alert, FigureImage, Loader, Metric, MetricGrid, PageHeader, Section, Table } from "../components/ui.jsx";

const COLUMNS = [
  { key: "Model", label: "Model" },
  { key: "ROC_AUC", label: "ROC AUC", align: "right", render: (v) => fmtNum(v, 4) },
  { key: "PR_AUC", label: "PR AUC", align: "right", render: (v) => fmtNum(v, 4) },
  { key: "Precision", label: "Precision", align: "right", render: (v) => fmtPct(v * 100) },
  { key: "Recall", label: "Recall", align: "right", render: (v) => fmtPct(v * 100) },
  { key: "F1", label: "F1", align: "right", render: (v) => fmtNum(v, 3) },
];

export default function HistoricalQuality() {
  const state = useAsync(api.historical, []);

  return (
    <>
      <PageHeader title="🔍 Historical Escalation Review & Quality Analysis">
        Trained on the <strong>486 historically escalated tickets</strong> to analyze historical escalation quality,
        uncover patterns of avoidable escalations, and support Meera's retrospective audits.
      </PageHeader>

      <MetricGrid cols={3}>
        <Metric label="Historical Escalated Tickets" value="486" />
        <Metric label="True Avoidable Rate" value="56.58%" help="275 of 486 escalations had non-code outcomes" />
        <Metric label="Sep Holdout ROC-AUC" value="0.546" help="Evaluated on 182 September escalations" />
      </MetricGrid>

      <Loader state={state}>
        {(data) => (
          <>
            {data.comparison.length > 0 && (
              <Section title="Historical Model Reconciled Performance (Empirical Evaluation)">
                <Table columns={COLUMNS} rows={data.comparison} />
              </Section>
            )}

            <Section title="Key Drivers of Avoidable Escalations (Logistic Regression Coefficients)">
              <FigureImage
                url={data.figure_url}
                fallback="ℹ️ Calibration & feature importance chart will be generated when pipeline executes."
              />
            </Section>
          </>
        )}
      </Loader>

      <div className="mt-8">
        <Alert kind="info" title="💡 Key Insights from Historical Escalation Analysis:">
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              <strong>Report Export Failing (+1.82 log-odds)</strong>: Massive concentration of duplicate tickets caused
              by unlinked #ENG-402 defect.
            </li>
            <li>
              <strong>Agent Behavioral Variation</strong>: Rahul T (+0.94 log-odds) has an actual-to-expected escalation
              ratio of 1.79x, with 61.8% avoidable escalations.
            </li>
            <li>
              <strong>First-Response Speed</strong>: High rush-to-escalate within 1 hour often bypasses basic
              configuration verification.
            </li>
          </ol>
        </Alert>
      </div>
    </>
  );
}
