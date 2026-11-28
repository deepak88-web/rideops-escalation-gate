"""
Pydantic request schemas for the RideOps Escalation Gate API.

Validation mirrors the constraints the Streamlit widgets used to enforce
(selectboxes restricted to the canonical taxonomies, bounded number inputs, etc.).
"""

from typing import Optional

from pydantic import BaseModel, Field, field_validator

from src.config import (
    CANONICAL_AGENTS,
    CANONICAL_CATEGORIES,
    CANONICAL_CHANNELS,
    CANONICAL_CLIENT_TIERS,
    CANONICAL_PRIORITIES,
)

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
OTHER_AGENT_LABEL = "(Other / New Agent)"

DECISION_OPTIONS = [
    "Resolved at L1 (Followed Checklist)",
    "Escalated to Tier 3 Eng (Gate Passed)",
    "Escalated to Tier 3 Eng (Manager Override)",
    "Referred to Operations Lead for Review",
]


def _one_of(value: str, allowed: list, label: str) -> str:
    if value not in allowed:
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value


class TriageRequest(BaseModel):
    category: str
    priority: str
    channel: str
    client_tier: str
    assigned_agent: str
    weekday: str
    hrs_to_first_response: float = Field(ge=0.0, le=72.0)
    hour_of_day: int = Field(ge=0, le=23)
    is_repeat_contact: bool = False
    client_prior_tickets: int = Field(ge=0, le=200)
    description: str = ""

    @field_validator("category")
    @classmethod
    def _category(cls, v):
        return _one_of(v, CANONICAL_CATEGORIES, "category")

    @field_validator("priority")
    @classmethod
    def _priority(cls, v):
        return _one_of(v, CANONICAL_PRIORITIES, "priority")

    @field_validator("channel")
    @classmethod
    def _channel(cls, v):
        return _one_of(v, CANONICAL_CHANNELS, "channel")

    @field_validator("client_tier")
    @classmethod
    def _tier(cls, v):
        return _one_of(v, CANONICAL_CLIENT_TIERS, "client_tier")

    @field_validator("assigned_agent")
    @classmethod
    def _agent(cls, v):
        return _one_of(v, CANONICAL_AGENTS + [OTHER_AGENT_LABEL], "assigned_agent")

    @field_validator("weekday")
    @classmethod
    def _weekday(cls, v):
        return _one_of(v, WEEKDAYS, "weekday")


class DecisionRequest(BaseModel):
    ticket_id: str = Field(min_length=1)
    agent_id: str = Field(min_length=1)
    category: str
    priority: str
    client_tier: str
    predicted_probability: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    gate_active: bool
    actual_decision: str
    override_reason: str = ""

    @field_validator("actual_decision")
    @classmethod
    def _decision(cls, v):
        return _one_of(v, DECISION_OPTIONS, "actual_decision")


class AssociateRequest(BaseModel):
    agent_id: str = Field(min_length=1)
    category: str
    priority: str
    client_tier: str
