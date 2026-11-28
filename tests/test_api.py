"""
Integration tests for the FastAPI backend (replaces the Streamlit UI layer).

Uses a temporary SQLite file so the real data/overrides.db is never touched.
"""

import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import sessions
from src.config import PROCESSED_DATA_PATH


def _ticket(**overrides):
    base = {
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
    base.update(overrides)
    return base


class TestApi(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls._db_patch = patch(
            "src.logging.override_logger.OVERRIDE_DB_PATH",
            Path(cls._tmp.name) / "overrides_test.db",
        )
        cls._db_patch.start()
        cls._client_ctx = TestClient(app)
        cls.client = cls._client_ctx.__enter__()  # runs lifespan (seeds the temp DB, loads models)

    @classmethod
    def tearDownClass(cls):
        cls._client_ctx.__exit__(None, None, None)
        cls._db_patch.stop()
        cls._tmp.cleanup()

    def setUp(self):
        sessions.clear()

    # ---- meta ----
    def test_health(self):
        self.assertEqual(self.client.get("/api/health").json(), {"status": "ok"})

    def test_meta_exposes_taxonomy_models_and_presets(self):
        data = self.client.get("/api/meta").json()
        self.assertIn("Report export failing", data["taxonomy"]["categories"])
        self.assertIn("(Other / New Agent)", data["taxonomy"]["agents"])
        self.assertTrue(data["models"]["live_gate_ready"])
        self.assertEqual(data["models"]["live_threshold"], 0.82)
        self.assertEqual(len(data["presets"]), 5)
        self.assertEqual(data["active_tickets"], 1444)

    # ---- triage gate ----
    def test_assess_returns_probability_and_checklist(self):
        r = self.client.post("/api/triage/assess", json=_ticket())
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertTrue(0.0 <= body["probability"] <= 1.0)
        self.assertEqual(body["gate_active"], body["probability"] >= body["threshold"])
        self.assertEqual(len(body["checklist"]), 3)
        self.assertIn("rate card", body["checklist"][0].lower())

    def test_assess_accepts_unseen_agent(self):
        r = self.client.post("/api/triage/assess", json=_ticket(assigned_agent="(Other / New Agent)"))
        self.assertEqual(r.status_code, 200)

    def test_assess_rejects_invalid_inputs(self):
        self.assertEqual(self.client.post("/api/triage/assess", json=_ticket(category="Nope")).status_code, 422)
        self.assertEqual(self.client.post("/api/triage/assess", json=_ticket(hour_of_day=24)).status_code, 422)
        self.assertEqual(self.client.post("/api/triage/assess", json=_ticket(hrs_to_first_response=100)).status_code, 422)

    # ---- known issues ----
    def test_known_issue_search_by_query_and_category(self):
        by_query = self.client.get("/api/known-issues", params={"query": "ENG-402"}).json()["issues"]
        self.assertEqual([i["issue_id"] for i in by_query], ["ISS-101"])
        by_cat = self.client.get("/api/known-issues", params={"category": "Report export failing"}).json()["issues"]
        self.assertTrue(by_cat and all(i["category"] == "Report export failing" for i in by_cat))

    def test_associate_known_issue_logs_decision(self):
        before = self.client.get("/api/cockpit").json()["overrides"]["total_decisions"]
        r = self.client.post("/api/known-issues/ISS-101/associate", json={
            "agent_id": "Rahul T", "category": "Report export failing",
            "priority": "P2", "client_tier": "Mid-market",
        })
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["eng_reference"], "ENG-402")
        after = self.client.get("/api/cockpit").json()["overrides"]
        self.assertEqual(after["total_decisions"], before + 1)
        self.assertEqual(after["recent"][0]["known_issue_id"], "ISS-101")

    def test_associate_unknown_issue_is_404(self):
        r = self.client.post("/api/known-issues/ISS-999/associate", json={
            "agent_id": "Rahul T", "category": "x", "priority": "P2", "client_tier": "SMB",
        })
        self.assertEqual(r.status_code, 404)

    # ---- decision logging ----
    def _decision(self, **overrides):
        base = {
            "ticket_id": "SUP-TEST-1", "agent_id": "Rahul T",
            "category": "Billing / invoice discrepancy", "priority": "P2", "client_tier": "Enterprise",
            "predicted_probability": 0.9, "gate_active": True,
            "actual_decision": "Resolved at L1 (Followed Checklist)", "override_reason": "",
        }
        base.update(overrides)
        return base

    def test_commit_decision_persists_to_sqlite(self):
        r = self.client.post("/api/decisions", json=self._decision())
        self.assertEqual(r.status_code, 201)
        recent = self.client.get("/api/cockpit").json()["overrides"]["recent"]
        self.assertEqual(recent[0]["ticket_id"], "SUP-TEST-1")
        self.assertEqual(recent[0]["model_recommendation"], "Gate Activated: L1 Guidance Required")
        self.assertEqual(recent[0]["is_override"], 0)

    def test_override_requires_justification(self):
        bad = self._decision(actual_decision="Escalated to Tier 3 Eng (Manager Override)")
        self.assertEqual(self.client.post("/api/decisions", json=bad).status_code, 422)
        good = self._decision(
            ticket_id="SUP-TEST-2",
            actual_decision="Escalated to Tier 3 Eng (Manager Override)",
            override_reason="Client VP escalated.",
        )
        self.assertEqual(self.client.post("/api/decisions", json=good).status_code, 201)
        recent = self.client.get("/api/cockpit").json()["overrides"]["recent"]
        self.assertEqual(recent[0]["is_override"], 1)

    # ---- analytics views ----
    def test_cockpit_matches_known_q3_figures(self):
        data = self.client.get("/api/cockpit").json()
        self.assertEqual(data["kpis"]["total_tickets"], 1444)
        self.assertEqual(data["kpis"]["open_backlog"], 48)
        self.assertEqual(data["queues"]["open_l1"] + data["queues"]["open_engineering"], 48)
        self.assertEqual(sum(b["count"] for b in data["ageing"]["bands"]), 48)
        self.assertEqual(len(data["ageing"]["tickets"]), 48)
        self.assertGreater(len(data["weekly"]), 0)

    def test_historical_and_agents_views(self):
        hist = self.client.get("/api/historical").json()
        self.assertTrue(any("Logistic" in row["Model"] for row in hist["comparison"]))
        agents = self.client.get("/api/agents").json()
        names = [row["assigned_agent"] for row in agents["scorecard"]]
        self.assertIn("Karan B", names)
        self.assertIn("Rahul T", names)

    def test_figure_endpoint_serves_png_and_blocks_traversal(self):
        ok = self.client.get("/api/figures/fg_agent_benchmarking.png")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.headers["content-type"], "image/png")
        self.assertEqual(self.client.get("/api/figures/missing.png").status_code, 404)
        self.assertEqual(self.client.get("/api/figures/..%2Fconfig.png").status_code, 404)

    # ---- data refresh ----
    def test_upload_validate_apply_and_reset_flow(self):
        headers = {"X-Session-Id": "test-session"}
        raw = pd.read_csv(PROCESSED_DATA_PATH).head(60)
        keep = [
            "ticket_id", "created_at", "channel", "client_id", "client_name", "client_tier",
            "category", "priority", "description", "assigned_agent", "first_response_at",
            "escalated_to_eng", "eng_ticket_id", "eng_handoffs", "eng_outcome", "status",
            "first_closed_at", "final_closed_at", "reopen_count", "csat_score",
        ]
        csv_bytes = raw[keep].to_csv(index=False).encode()

        v = self.client.post("/api/data/validate", headers=headers,
                             files={"file": ("tickets.csv", io.BytesIO(csv_bytes), "text/csv")}).json()
        self.assertTrue(v["valid"], v)
        self.assertEqual(v["records"], 60)
        self.assertEqual(len(v["preview"]), 10)

        applied = self.client.post("/api/data/apply", headers=headers).json()
        self.assertEqual(applied["rows"], 60)
        self.assertTrue(applied["is_custom_dataset"])
        self.assertEqual(self.client.get("/api/cockpit", headers=headers).json()["kpis"]["total_tickets"], 60)

        # Another browser session still sees the baseline dataset
        self.assertEqual(self.client.get("/api/data/status", headers={"X-Session-Id": "other"}).json()["rows"], 1444)

        reset = self.client.post("/api/data/reset", headers=headers).json()
        self.assertEqual(reset["rows"], 1444)
        self.assertFalse(reset["is_custom_dataset"])

    def test_upload_with_missing_columns_fails_validation(self):
        bad = b"ticket_id,created_at\nA1,2026-09-01\n"
        v = self.client.post("/api/data/validate",
                             files={"file": ("bad.csv", io.BytesIO(bad), "text/csv")}).json()
        self.assertFalse(v["valid"])
        self.assertIn("Missing required columns", v["errors"][0])

    def test_apply_without_validated_upload_is_conflict(self):
        self.assertEqual(self.client.post("/api/data/apply", headers={"X-Session-Id": "fresh"}).status_code, 409)


if __name__ == "__main__":
    unittest.main()
