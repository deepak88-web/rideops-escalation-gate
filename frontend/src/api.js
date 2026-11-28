// Thin fetch wrapper around the FastAPI backend.
// A per-browser session id lets the server keep each user's uploaded dataset separate
// (this replaces Streamlit's st.session_state).

const SESSION_KEY = "rideops_session_id";

function sessionId() {
  let id = localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function errorMessage(detail, status) {
  if (!detail) return `Request failed (${status})`;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg || JSON.stringify(d)).join("; ");
  return JSON.stringify(detail);
}

async function request(path, { method = "GET", body, formData } = {}) {
  const headers = { "X-Session-Id": sessionId() };
  const options = { method, headers };
  if (formData) {
    options.body = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    throw new Error(errorMessage(data && data.detail, res.status));
  }
  return data;
}

export const api = {
  meta: () => request("/meta"),
  assess: (ticket) => request("/triage/assess", { method: "POST", body: ticket }),
  suggestTicketId: () => request("/triage/suggest-ticket-id"),
  knownIssues: (query, category) =>
    request(`/known-issues?query=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}`),
  associateIssue: (issueId, payload) =>
    request(`/known-issues/${encodeURIComponent(issueId)}/associate`, { method: "POST", body: payload }),
  commitDecision: (payload) => request("/decisions", { method: "POST", body: payload }),
  historical: () => request("/historical"),
  cockpit: () => request("/cockpit"),
  agents: () => request("/agents"),
  dataStatus: () => request("/data/status"),
  validateUpload: (file) => {
    const formData = new FormData();
    formData.append("file", file);
    return request("/data/validate", { method: "POST", formData });
  },
  applyUpload: () => request("/data/apply", { method: "POST" }),
  resetDataset: () => request("/data/reset", { method: "POST" }),
};
