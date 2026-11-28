import { useRef, useState } from "react";
import { api } from "../api.js";
import { useAsync } from "../hooks.js";
import { fmtInt } from "../format.js";
import { Alert, Card, Loader, Metric, MetricGrid, PageHeader, Section, Spinner, Table } from "../components/ui.jsx";

export default function DataRefresh({ onDatasetChanged }) {
  const status = useAsync(api.dataStatus, []);
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [validating, setValidating] = useState(false);
  const [fileName, setFileName] = useState(null);
  const [validation, setValidation] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  async function handleFile(file) {
    if (!file) return;
    setFileName(file.name);
    setValidation(null);
    setError(null);
    setNotice(null);
    setValidating(true);
    try {
      setValidation(await api.validateUpload(file));
    } catch (e) {
      setError(e.message);
    } finally {
      setValidating(false);
    }
  }

  async function apply() {
    setError(null);
    try {
      await api.applyUpload();
      setNotice({ kind: "success", text: "Cockpit successfully refreshed with uploaded dataset! Navigate to tabs above to view." });
      setValidation(null);
      setFileName(null);
      if (inputRef.current) inputRef.current.value = "";
      status.reload();
      onDatasetChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  async function reset() {
    setError(null);
    try {
      await api.resetDataset();
      setNotice({ kind: "info", text: "Cockpit reset to original Q3 baseline dataset." });
      setValidation(null);
      setFileName(null);
      if (inputRef.current) inputRef.current.value = "";
      status.reload();
      onDatasetChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  const previewColumns =
    validation?.valid && validation.preview.length > 0
      ? Object.keys(validation.preview[0]).map((key) => ({ key, label: key }))
      : [];

  return (
    <>
      <PageHeader title="📁 Operational Data Upload & Refresh Center">
        Upload newly extracted support ticket datasets to refresh cockpit metrics, backlog inspection, and agent
        benchmarks without altering the historical baseline or retraining ML models.
      </PageHeader>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`rounded-xl border-2 border-dashed p-8 text-center transition ${
          dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-white"
        }`}
      >
        <p className="text-sm font-semibold text-ink">Upload New Support Tickets CSV File:</p>
        <p className="mt-1 text-xs text-slate-500">Drag and drop a .csv file here, or</p>
        <button type="button" className="btn-secondary mt-3" onClick={() => inputRef.current?.click()}>
          Browse files
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
          aria-label="Upload support tickets CSV"
        />
        {fileName && <p className="mt-3 text-xs text-slate-600">Selected: {fileName}</p>}
      </div>

      <div className="mt-6 space-y-4">
        {validating && (
          <>
            <Alert kind="info">Validating uploaded CSV against schema dictionaries, data types, and timestamps...</Alert>
            <Spinner label="Validating…" />
          </>
        )}

        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}

        {validation && !validation.valid && (
          <Alert kind="error" title="❌ Validation Failed: The uploaded file violates schema or integrity rules:">
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {validation.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </Alert>
        )}

        {validation?.valid && (
          <>
            <Alert kind="success">
              ✅ <strong>Validation Succeeded</strong>: File is valid and clean! ({fmtInt(validation.records)} records parsed)
            </Alert>
            <MetricGrid cols={3}>
              <Metric label="Uploaded Records" value={fmtInt(validation.records)} />
              <Metric label="Open Backlog" value={fmtInt(validation.open_backlog)} />
              <Metric label="Escalated Tickets" value={fmtInt(validation.escalated)} />
            </MetricGrid>
            <Table columns={previewColumns} rows={validation.preview} maxHeight="20rem" />
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" className="btn-primary" onClick={apply}>
                🚀 Apply Uploaded Dataset to Cockpit
              </button>
              <button type="button" className="btn-secondary" onClick={reset}>
                🔄 Reset to Baseline Q3 Dataset
              </button>
            </div>
          </>
        )}
      </div>

      {!validation?.valid && (
        <Section title="Current Active Dataset Metadata">
          <Loader state={status}>
            {(s) => (
              <Card>
                <ul className="space-y-1.5 text-sm text-slate-700">
                  <li>• <strong>Dataset Rows:</strong> <code>{fmtInt(s.rows)}</code></li>
                  <li>• <strong>Open Backlog Tickets:</strong> <code>{fmtInt(s.open_backlog)}</code></li>
                  {s.date_span && (
                    <li>• <strong>Date Span:</strong> <code>{s.date_span.start} to {s.date_span.end}</code></li>
                  )}
                  <li>• <strong>Source:</strong> <code>{s.is_custom_dataset ? "Uploaded dataset" : "Baseline Q3 dataset"}</code></li>
                </ul>
                <button type="button" className="btn-secondary mt-4 w-full" onClick={reset}>
                  🔄 Reset to Historical Baseline
                </button>
              </Card>
            )}
          </Loader>
        </Section>
      )}
    </>
  );
}
