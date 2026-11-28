import { useState } from "react";

const TONES = {
  bad: "text-red-600",
  good: "text-emerald-600",
  neutral: "text-slate-500",
};

export function PageHeader({ title, children }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
      {children && <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-600">{children}</p>}
    </header>
  );
}

export function Section({ title, caption, children, className = "" }) {
  return (
    <section className={`mt-8 ${className}`}>
      {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
      {caption && <p className="mt-1 text-sm text-slate-500">{caption}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Card({ children, className = "" }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

export function Metric({ label, value, delta, tone = "neutral", help }) {
  return (
    <div className="rounded-xl border border-slate-200 border-l-4 border-l-brand-600 bg-white p-4 shadow-sm" title={help}>
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-ink">{value}</div>
      {delta && <div className={`mt-1 text-xs font-medium ${TONES[tone]}`}>{delta}</div>}
    </div>
  );
}

export function MetricGrid({ children, cols = 3 }) {
  const map = {
    2: "sm:grid-cols-2",
    3: "sm:grid-cols-2 lg:grid-cols-3",
    4: "sm:grid-cols-2 lg:grid-cols-4",
    5: "sm:grid-cols-2 lg:grid-cols-5",
  };
  return <div className={`grid grid-cols-1 gap-4 ${map[cols]}`}>{children}</div>;
}

const ALERT_STYLES = {
  info: "border-blue-200 bg-blue-50 text-blue-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-red-200 bg-red-50 text-red-900",
};

export function Alert({ kind = "info", title, children }) {
  return (
    <div role="alert" className={`rounded-lg border px-4 py-3 text-sm leading-6 ${ALERT_STYLES[kind]}`}>
      {title && <div className="font-semibold">{title}</div>}
      {children}
    </div>
  );
}

export function Spinner({ label = "Loading…" }) {
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-slate-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
      {label}
    </div>
  );
}

export function Loader({ state, children }) {
  if (state.loading && !state.data) return <Spinner />;
  if (state.error) return <Alert kind="error" title="Could not load data">{state.error}</Alert>;
  return state.data ? children(state.data) : null;
}

export function Table({ columns, rows, empty = "No records.", maxHeight = "28rem" }) {
  if (!rows || rows.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{empty}</p>;
  }
  return (
    <div className="overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm" style={{ maxHeight }}>
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="sticky top-0 bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`whitespace-nowrap px-3 py-2.5 ${c.align === "right" ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, i) => (
            <tr key={row.id ?? row.ticket_id ?? i} className="odd:bg-white even:bg-slate-50/60 hover:bg-brand-50/50">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-2 align-top text-slate-700 ${c.wrap ? "min-w-[14rem]" : "whitespace-nowrap"} ${
                    c.align === "right" ? "text-right tabular-nums" : ""
                  }`}
                >
                  {c.render ? c.render(row[c.key], row) : row[c.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Select({ label, value, onChange, options, labels }) {
  return (
    <Field label={label}>
      <select className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {labels ? labels[o] : o}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Collapsible({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between px-5 py-3 text-left text-sm font-semibold text-ink"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {title}
        <span className={`transition ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && <div className="border-t border-slate-200 px-5 py-4">{children}</div>}
    </div>
  );
}

export function ChipFilter({ label, options, selected, onChange }) {
  const toggle = (opt) =>
    onChange(selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt]);
  return (
    <div>
      <span className="field-label">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const on = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => toggle(opt)}
              aria-pressed={on}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                on
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FigureImage({ url, fallback }) {
  if (!url) return <Alert kind="info">{fallback}</Alert>;
  return <img src={url} alt="" className="w-full rounded-xl border border-slate-200 bg-white shadow-sm" />;
}
