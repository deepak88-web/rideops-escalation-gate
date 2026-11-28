"""
RideOps Escalation Gate - FastAPI backend.

Replaces the Streamlit `app.py`. All business logic still lives in the `src/`
package (models, analysis, SQLite override logging, known issues, upload
validation); this module only exposes it over HTTP for the React frontend.

Run locally:
    uvicorn backend.main:app --reload --port 8000
"""

import random
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
from fastapi import APIRouter, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.analysis import assign_age_band, compute_weekly_volume_and_backlog  # noqa: E402
from src.config import (  # noqa: E402
    CANONICAL_AGENTS,
    CANONICAL_CATEGORIES,
    CANONICAL_CHANNELS,
    CANONICAL_CLIENT_TIERS,
    CANONICAL_PRIORITIES,
    FIGURES_DIR,
    LIVE_OPERATING_THRESHOLD,
    TABLES_DIR,
)
from src.data.known_issues import search_known_issues  # noqa: E402
from src.data.upload_validator import validate_uploaded_tickets_csv  # noqa: E402
from src.logging import (  # noqa: E402
    compute_override_metrics,
    get_logged_decisions,
    log_escalation_decision,
    seed_sample_overrides_if_empty,
)

from backend.schemas import (  # noqa: E402
    DECISION_OPTIONS,
    OTHER_AGENT_LABEL,
    WEEKDAYS,
    AssociateRequest,
    DecisionRequest,
    TriageRequest,
)
from backend.services import (  # noqa: E402
    PRESETS,
    ModelStore,
    build_checklist,
    df_to_records,
    safe_float,
    sessions,
)

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"

AGE_BAND_ORDER = ["Under 24 hours", "24–48 hours", "48–72 hours", "More than 72 hours"]
QUEUE_STATUSES = ["Open - with L1", "Open - with Engineering"]


@asynccontextmanager
async def lifespan(_: FastAPI):
    seed_sample_overrides_if_empty()
    ModelStore.load()
    yield


app = FastAPI(
    title="RideOps Escalation Gate API",
    description="Predictive escalation gate, operations cockpit and triage analytics for RideOps support tickets.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api")


def _session(x_session_id: Optional[str]) -> str:
    return (x_session_id or "default")[:64]


def _figure_url(filename: str) -> Optional[str]:
    return f"/api/figures/{filename}" if (FIGURES_DIR / filename).exists() else None


# ----------------------------------------------------------------------------
# Meta / health
# ----------------------------------------------------------------------------
@api.get("/health")
def health():
    return {"status": "ok"}


@api.get("/meta")
def meta(x_session_id: Optional[str] = Header(default=None)):
    """Everything the UI needs to render forms and the sidebar status panel."""
    df = sessions.get_active(_session(x_session_id))
    return {
        "taxonomy": {
            "categories": CANONICAL_CATEGORIES,
            "priorities": CANONICAL_PRIORITIES,
            "channels": CANONICAL_CHANNELS,
            "client_tiers": CANONICAL_CLIENT_TIERS,
            "agents": CANONICAL_AGENTS + [OTHER_AGENT_LABEL],
            "weekdays": WEEKDAYS,
            "decision_options": DECISION_OPTIONS,
        },
        "presets": PRESETS,
        "models": {
            "live_gate_ready": ModelStore.live_model is not None,
            "historical_ready": ModelStore.hist_model is not None,
            "live_threshold": LIVE_OPERATING_THRESHOLD,
        },
        "active_tickets": int(len(df)),
    }


@api.get("/figures/{filename}")
def figure(filename: str):
    path = (FIGURES_DIR / filename).resolve()
    if path.parent != FIGURES_DIR.resolve() or path.suffix.lower() != ".png" or not path.exists():
        raise HTTPException(status_code=404, detail="Figure not found")
    return FileResponse(path, media_type="image/png")


# ----------------------------------------------------------------------------
# Tab 1: L1 live triage gate, known issues, decision logging
# ----------------------------------------------------------------------------
@api.post("/triage/assess")
def assess(req: TriageRequest):
    model_agent = req.assigned_agent if req.assigned_agent in CANONICAL_AGENTS else "Unknown"
    record = pd.DataFrame([{
        "category": req.category,
        "priority": req.priority,
        "channel": req.channel,
        "client_tier": req.client_tier,
        "assigned_agent": model_agent,
        "weekday": req.weekday,
        "hrs_to_first_response": req.hrs_to_first_response,
        "hour_of_day": req.hour_of_day,
        "is_repeat_contact": int(req.is_repeat_contact),
        "client_prior_tickets": req.client_prior_tickets,
        "description": req.description,
    }])

    probability = None
    gate_active = True  # manual L1 checklist when the model is unavailable
    model = ModelStore.live_model
    if model is not None:
        probability = float(model.predict_proba(record)[0, 1])
        gate_active = probability >= LIVE_OPERATING_THRESHOLD

    return {
        "model_available": model is not None,
        "probability": probability,
        "threshold": LIVE_OPERATING_THRESHOLD,
        "gate_active": gate_active,
        "recommendation": (
            "Gate Activated: L1 Guidance Required" if gate_active
            else "Gate Passed: Engineering Escalation Approved"
        ),
        "checklist": build_checklist(req.category),
    }


@api.get("/known-issues")
def known_issues(query: str = "", category: str = ""):
    # Same rule as the Streamlit panel: a keyword search overrides the category filter.
    found = search_known_issues(query=query, category="" if query else category)
    return {"issues": df_to_records(found)}


@api.post("/known-issues/{issue_id}/associate")
def associate_known_issue(issue_id: str, req: AssociateRequest):
    issues = search_known_issues(query=issue_id)
    match = issues[issues["issue_id"].str.upper() == issue_id.upper()] if not issues.empty else issues
    if match.empty:
        raise HTTPException(status_code=404, detail=f"Known issue {issue_id} not found")
    issue = match.iloc[0]
    ticket_id = f"SUP-{np.random.randint(20000, 29999)}"
    record_id = log_escalation_decision(
        ticket_id=ticket_id,
        agent_id=req.agent_id,
        category=req.category,
        priority=req.priority,
        client_tier=req.client_tier,
        predicted_probability=0.99,
        model_recommendation="Known Defect Identified: Escalation Bypassed",
        actual_decision="Resolved at L1 (Linked to Known Issue)",
        is_override=False,
        override_reason=f"Linked to active issue {issue['issue_id']} ({issue['eng_reference']})",
        known_issue_id=issue["issue_id"],
    )
    return {
        "record_id": record_id,
        "ticket_id": ticket_id,
        "issue_id": issue["issue_id"],
        "eng_reference": issue["eng_reference"],
    }


@api.get("/triage/suggest-ticket-id")
def suggest_ticket_id():
    return {"ticket_id": f"SUP-{random.randint(12000, 19999)}"}


@api.post("/decisions", status_code=201)
def commit_decision(req: DecisionRequest):
    is_override = "Override" in req.actual_decision
    if is_override and not req.override_reason.strip():
        raise HTTPException(
            status_code=422,
            detail="Justification reason is required when overriding gate recommendations.",
        )
    record_id = log_escalation_decision(
        ticket_id=req.ticket_id,
        agent_id=req.agent_id,
        category=req.category,
        priority=req.priority,
        client_tier=req.client_tier,
        predicted_probability=req.predicted_probability if req.predicted_probability is not None else 0.0,
        model_recommendation=(
            "Gate Activated: L1 Guidance Required" if req.gate_active
            else "Gate Passed: Engineering Escalation Approved"
        ),
        actual_decision=req.actual_decision,
        is_override=is_override,
        override_reason=req.override_reason,
    )
    return {
        "record_id": record_id,
        "ticket_id": req.ticket_id,
        "agent_id": req.agent_id,
        "actual_decision": req.actual_decision,
    }


# ----------------------------------------------------------------------------
# Tab 2: Historical escalation quality
# ----------------------------------------------------------------------------
@api.get("/historical")
def historical():
    j2_path = TABLES_DIR / "j2_temporal_split_comparison.csv"
    table = pd.read_csv(j2_path) if j2_path.exists() else pd.DataFrame()
    return {
        "comparison": df_to_records(table),
        "figure_url": _figure_url("j_model_calibration_and_features.png"),
    }


# ----------------------------------------------------------------------------
# Tab 3: Operations, backlog & CX cockpit
# ----------------------------------------------------------------------------
@api.get("/cockpit")
def cockpit(x_session_id: Optional[str] = Header(default=None)):
    df = sessions.get_active(_session(x_session_id))
    if df.empty:
        raise HTTPException(status_code=404, detail="No ticket dataset is loaded.")

    closed_df = df[df["is_open"] == 0]
    open_tickets = df[df["is_open"] == 1].copy()

    n_closed = int(len(closed_df))
    n_csat = int(closed_df["csat_score"].notna().sum())
    csat_resp_rate = (n_csat / n_closed * 100) if n_closed > 0 else 0.0
    avg_csat = float(closed_df["csat_score"].mean()) if n_csat > 0 else 0.0
    n_reopened = int((closed_df["reopen_count"] > 0).sum())
    reopen_rate = (n_reopened / n_closed * 100) if n_closed > 0 else 0.0

    # Backlog dynamics
    weekly = compute_weekly_volume_and_backlog(df)
    l1_queue = int((open_tickets["status"] == "Open - with L1").sum())
    eng_queue = int((open_tickets["status"] == "Open - with Engineering").sum())

    # Ticket ageing
    open_tickets["age_band"] = open_tickets["open_age_hrs"].apply(assign_age_band)
    age_counts = {band: int((open_tickets["age_band"] == band).sum()) for band in AGE_BAND_ORDER}
    open_sorted = open_tickets.sort_values(["priority", "open_age_hrs"], ascending=[True, False])
    open_rows = df_to_records(open_sorted, [
        "ticket_id", "priority", "category", "client_name", "client_tier",
        "assigned_agent", "status", "open_age_hrs", "age_band", "is_repeat_contact",
    ])

    # CX monitoring
    esc_csat = safe_float(closed_df[closed_df["is_escalated"] == 1]["csat_score"].mean())
    non_esc_csat = safe_float(closed_df[closed_df["is_escalated"] == 0]["csat_score"].mean())

    csat_speed = (
        closed_df.groupby("csat_score")["resolution_hrs"]
        .agg(median_hours="median", p90_hours=lambda s: np.percentile(s, 90))
        .round(1)
        .reset_index()
    )

    csat_dist = pd.crosstab(closed_df["csat_score"], closed_df["is_escalated"], normalize="columns") * 100
    csat_dist = csat_dist.reindex(columns=[0, 1], fill_value=0.0)
    csat_dist = csat_dist.rename(columns={0: "non_escalated", 1: "escalated"}).reset_index()

    # SQLite override monitoring
    stats = compute_override_metrics()
    decisions = get_logged_decisions(limit=15)

    return {
        "kpis": {
            "total_tickets": int(len(df)),
            "open_backlog": int(len(open_tickets)),
        },
        "weekly": df_to_records(weekly),
        "queues": {
            "open_l1": l1_queue,
            "open_engineering": eng_queue,
            "mix": [
                {"queue": QUEUE_STATUSES[0], "count": l1_queue},
                {"queue": QUEUE_STATUSES[1], "count": eng_queue},
            ],
        },
        "ageing": {
            "bands": [{"band": b, "count": age_counts[b]} for b in AGE_BAND_ORDER],
            "tickets": open_rows,
            "filters": {
                "priorities": ["P1", "P2", "P3", "P4"],
                "categories": sorted(df["category"].dropna().unique().tolist()),
                "statuses": QUEUE_STATUSES,
            },
        },
        "cx": {
            "avg_csat": avg_csat,
            "csat_response_rate": csat_resp_rate,
            "csat_responses": n_csat,
            "closed_tickets": n_closed,
            "reopen_rate": reopen_rate,
            "escalated_csat": esc_csat,
            "non_escalated_csat": non_esc_csat,
            "speed_vs_csat": df_to_records(csat_speed),
            "distribution": df_to_records(csat_dist),
        },
        "overrides": {
            "total_decisions": stats["total_decisions"],
            "total_overrides": stats["total_overrides"],
            "override_rate": stats["override_rate"],
            "agreement_rate": stats["agreement_rate"],
            "recent": df_to_records(decisions, [
                c for c in [
                    "id", "ticket_id", "agent_id", "category", "priority",
                    "predicted_probability", "model_recommendation", "actual_decision",
                    "is_override", "override_reason", "known_issue_id", "final_outcome", "created_at",
                ] if c in decisions.columns
            ]),
        },
    }


# ----------------------------------------------------------------------------
# Tab 4: Agent quality & the Karan check
# ----------------------------------------------------------------------------
@api.get("/agents")
def agents():
    path = TABLES_DIR / "g1_agent_scorecard.csv"
    scorecard = pd.read_csv(path) if path.exists() else pd.DataFrame()
    return {
        "scorecard": df_to_records(scorecard),
        "figure_url": _figure_url("fg_agent_benchmarking.png"),
    }


# ----------------------------------------------------------------------------
# Tab 5: Data refresh & CSV upload
# ----------------------------------------------------------------------------
def _dataset_status(df: pd.DataFrame, custom: bool) -> dict:
    span = None
    if not df.empty and "created_at" in df.columns:
        created = pd.to_datetime(df["created_at"], errors="coerce")
        span = {"start": created.min().strftime("%Y-%m-%d"), "end": created.max().strftime("%Y-%m-%d")}
    return {
        "rows": int(len(df)),
        "open_backlog": int((df["is_open"] == 1).sum()) if "is_open" in df.columns else 0,
        "date_span": span,
        "is_custom_dataset": custom,
    }


@api.get("/data/status")
def data_status(x_session_id: Optional[str] = Header(default=None)):
    sid = _session(x_session_id)
    return _dataset_status(sessions.get_active(sid), sessions.has_custom_dataset(sid))


@api.post("/data/validate")
async def validate_upload(
    file: UploadFile = File(...),
    x_session_id: Optional[str] = Header(default=None),
):
    sid = _session(x_session_id)
    contents = await file.read()
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than the 25 MB upload limit.")
    file.file.seek(0)

    is_valid, errors, processed = validate_uploaded_tickets_csv(file.file)
    if not is_valid:
        sessions.set_pending(sid, None)
        return {"valid": False, "errors": errors}

    sessions.set_pending(sid, processed)
    return {
        "valid": True,
        "errors": [],
        "records": int(len(processed)),
        "open_backlog": int((processed["is_open"] == 1).sum()),
        "escalated": int((processed["is_escalated"] == 1).sum()),
        "preview": df_to_records(processed.head(10)),
    }


@api.post("/data/apply")
def apply_upload(x_session_id: Optional[str] = Header(default=None)):
    sid = _session(x_session_id)
    if not sessions.apply_pending(sid):
        raise HTTPException(status_code=409, detail="No validated upload is waiting to be applied.")
    return _dataset_status(sessions.get_active(sid), True)


@api.post("/data/reset")
def reset_dataset(x_session_id: Optional[str] = Header(default=None)):
    sid = _session(x_session_id)
    sessions.reset(sid)
    return _dataset_status(sessions.get_active(sid), False)


app.include_router(api)


# ----------------------------------------------------------------------------
# Serve the built React app (production / Docker). In development Vite serves it.
# ----------------------------------------------------------------------------
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and FRONTEND_DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
