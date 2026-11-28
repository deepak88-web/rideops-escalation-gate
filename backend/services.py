"""
Shared services for the API: model/data loading, per-session dataset state,
JSON serialisation helpers and the L1 diagnostic checklists.

This module is the FastAPI equivalent of the helpers + `st.session_state`
handling that lived at the top of the old Streamlit app.py.
"""

import json
from collections import OrderedDict
from threading import Lock
from typing import Any, Dict, List, Optional

import joblib
import pandas as pd

from src.config import LIVE_MODEL_PATH, MODEL_PATH, PROCESSED_DATA_PATH

DATE_COLUMNS = ["created_at", "first_response_at", "first_closed_at", "final_closed_at", "week_start"]
MAX_SESSIONS = 100


# ----------------------------------------------------------------------------
# Models & baseline data (loaded once, like @st.cache_resource / @st.cache_data)
# ----------------------------------------------------------------------------
class ModelStore:
    live_model: Any = None
    hist_model: Any = None
    baseline_df: pd.DataFrame = pd.DataFrame()

    @classmethod
    def load(cls) -> None:
        cls.live_model = cls._safe_load(LIVE_MODEL_PATH)
        cls.hist_model = cls._safe_load(MODEL_PATH)
        cls.baseline_df = load_ticket_data()

    @staticmethod
    def _safe_load(path):
        if path.exists():
            try:
                return joblib.load(path)
            except Exception:
                return None
        return None


def load_ticket_data() -> pd.DataFrame:
    """Load the cleaned support-ticket dataset (same logic as the old Streamlit loader)."""
    if PROCESSED_DATA_PATH.exists():
        df = pd.read_csv(PROCESSED_DATA_PATH)
        for col in DATE_COLUMNS:
            if col in df.columns:
                df[col] = pd.to_datetime(df[col], errors="coerce")
        return df
    return pd.DataFrame()


# ----------------------------------------------------------------------------
# Per-session dataset state (replaces st.session_state["active_df"])
# ----------------------------------------------------------------------------
class SessionStore:
    """Holds each browser session's active dataset and any validated-but-unapplied upload."""

    def __init__(self, max_sessions: int = MAX_SESSIONS):
        self._sessions: "OrderedDict[str, Dict[str, Optional[pd.DataFrame]]]" = OrderedDict()
        self._lock = Lock()
        self._max = max_sessions

    def _entry(self, session_id: str) -> Dict[str, Optional[pd.DataFrame]]:
        with self._lock:
            if session_id in self._sessions:
                self._sessions.move_to_end(session_id)
            else:
                self._sessions[session_id] = {"active": None, "pending": None}
                while len(self._sessions) > self._max:
                    self._sessions.popitem(last=False)
            return self._sessions[session_id]

    def get_active(self, session_id: str) -> pd.DataFrame:
        entry = self._entry(session_id)
        return entry["active"] if entry["active"] is not None else ModelStore.baseline_df

    def has_custom_dataset(self, session_id: str) -> bool:
        return self._entry(session_id)["active"] is not None

    def set_pending(self, session_id: str, df: Optional[pd.DataFrame]) -> None:
        self._entry(session_id)["pending"] = df

    def apply_pending(self, session_id: str) -> bool:
        entry = self._entry(session_id)
        if entry["pending"] is None:
            return False
        entry["active"] = entry["pending"]
        entry["pending"] = None
        return True

    def reset(self, session_id: str) -> None:
        entry = self._entry(session_id)
        entry["active"] = None
        entry["pending"] = None

    def clear(self) -> None:
        with self._lock:
            self._sessions.clear()


sessions = SessionStore()


# ----------------------------------------------------------------------------
# Serialisation helpers
# ----------------------------------------------------------------------------
def df_to_records(df: pd.DataFrame, columns: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """DataFrame -> JSON-safe list of dicts (NaN/NaT -> null, timestamps -> ISO strings)."""
    if df is None or df.empty:
        return []
    out = df[columns] if columns else df
    return json.loads(out.to_json(orient="records", date_format="iso"))


def safe_float(value: Any, digits: Optional[int] = None) -> Optional[float]:
    """float(value) or None when value is NaN/None."""
    if value is None or pd.isna(value):
        return None
    return round(float(value), digits) if digits is not None else float(value)


# ----------------------------------------------------------------------------
# L1 diagnostic checklists (verbatim from the Streamlit triage tab)
# ----------------------------------------------------------------------------
def build_checklist(category: str) -> List[str]:
    c = category.lower()
    if "billing" in c:
        return [
            "Verify rate card parameters against signed client contract schedule.",
            "Check if night shift surcharge or toll multiplier was toggled during roster generation.",
            "Request itemized trip billing CSV from client to verify individual discrepancy lines.",
        ]
    if "roster" in c or "booking" in c:
        return [
            "Verify client roster upload CSV format against standard UTF-8 template.",
            "Check for duplicate employee IDs or unmapped pickup geocodes in shift rows.",
            "Re-trigger roster validation batch before escalating to database administrator.",
        ]
    if "live tracking" in c or "gps" in c:
        return [
            "Verify driver mobile app background location permissions and battery optimization settings.",
            "Confirm driver device connectivity with carrier telemetry stream.",
            "Check if issue is isolated to a single driver or affects fleet-wide dispatch.",
        ]
    if "otp" in c or "boarding" in c:
        return [
            "Verify if carrier SMS gateway outage is logged with telecom provider.",
            "Check if driver and passenger app build versions are up-to-date (minimum v2.4.0).",
            "Test passenger boarding manual override workflow in admin dispatch console.",
        ]
    return [
        "Verify client browser cache, cookies, and app version.",
        "Attempt to reproduce the issue with identical client user role permissions.",
        "Attach complete reproduction steps, client screenshots, and error logs.",
    ]


# ----------------------------------------------------------------------------
# Pre-configured triage scenarios (verbatim from the Streamlit preset selector)
# ----------------------------------------------------------------------------
DEFAULT_TICKET = {
    "category": "Billing / invoice discrepancy",
    "priority": "P2",
    "channel": "Email",
    "client_tier": "Enterprise",
    "assigned_agent": "Rahul T",
    "weekday": "Wednesday",
    "hrs_to_first_response": 1.5,
    "hour_of_day": 11,
    "is_repeat_contact": False,
    "client_prior_tickets": 3,
    "description": "Client reports invoice calculation error on weekend roster trip.",
}

PRESETS = [
    {
        "id": "custom",
        "label": "Custom Input",
        "ticket": DEFAULT_TICKET,
    },
    {
        "id": "scenario_a",
        "label": "Scenario A: 'Report export failing' (Active Known Issue ENG-402 - High Avoidable Risk)",
        "ticket": {
            "category": "Report export failing",
            "priority": "P2",
            "channel": "Client portal",
            "client_tier": "Mid-market",
            "assigned_agent": "Rahul T",
            "weekday": "Tuesday",
            "hrs_to_first_response": 2.5,
            "hour_of_day": 14,
            "is_repeat_contact": True,
            "client_prior_tickets": 6,
            "description": "Transport admin reports monthly MIS CSV export spinning indefinitely and failing with gateway 504 timeout.",
        },
    },
    {
        "id": "scenario_b",
        "label": "Scenario B: 'Roster / booking not syncing' (Backend Sync Failure - Legitimate Defect Profile)",
        "ticket": {
            "category": "Roster / booking not syncing",
            "priority": "P1",
            "channel": "Client portal",
            "client_tier": "Enterprise",
            "assigned_agent": "Vikram S",
            "weekday": "Monday",
            "hrs_to_first_response": 0.4,
            "hour_of_day": 9,
            "is_repeat_contact": False,
            "client_prior_tickets": 12,
            "description": "Automated driver roster ingestion service timing out and corrupting airport shift manifests.",
        },
    },
    {
        "id": "scenario_c",
        "label": "Scenario C: 'Billing / invoice discrepancy' (Rate Card Config - High Avoidable Risk)",
        "ticket": {
            "category": "Billing / invoice discrepancy",
            "priority": "P3",
            "channel": "Email",
            "client_tier": "SMB",
            "assigned_agent": "Karan B",
            "weekday": "Wednesday",
            "hrs_to_first_response": 1.0,
            "hour_of_day": 11,
            "is_repeat_contact": True,
            "client_prior_tickets": 2,
            "description": "Client disputing extra toll surcharge billed on night shift roster. Needs rate card config reconciliation.",
        },
    },
    {
        "id": "scenario_d",
        "label": "Scenario D: 'Live tracking / GPS incorrect' (Driver Telemetry - L1 Diagnostic Required)",
        "ticket": {
            "category": "Live tracking / GPS incorrect",
            "priority": "P2",
            "channel": "Phone",
            "client_tier": "Enterprise",
            "assigned_agent": "Karan B",
            "weekday": "Tuesday",
            "hrs_to_first_response": 1.5,
            "hour_of_day": 14,
            "is_repeat_contact": True,
            "client_prior_tickets": 8,
            "description": "Fleet manager reports cab telemetry marker lagging by 8 minutes on live dispatch map. Needs driver device GPS and app permissions check.",
        },
    },
]
