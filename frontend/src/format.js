export const fmtInt = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
export const fmtNum = (n, d = 2) => (n == null ? "—" : Number(n).toFixed(d));
export const fmtPct = (n, d = 1) => (n == null ? "—" : `${Number(n).toFixed(d)}%`);
export const fmtFrac = (n, d = 1) => (n == null ? "—" : `${(Number(n) * 100).toFixed(d)}%`);
export const fmtHrs = (n, d = 1) => (n == null ? "—" : `${Number(n).toFixed(d)} hrs`);
export const fmtX = (n) => (n == null ? "—" : `${Number(n).toFixed(2)}x`);
export const fmtDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
};
