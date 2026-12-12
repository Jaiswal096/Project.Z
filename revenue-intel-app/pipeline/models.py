from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import CheckConstraint, Float, ForeignKey, Integer, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

Vertical = Literal["healthcare", "tech_infra", "public_infra"]
WindowStatus = Literal["open", "closing", "closed"]
DealOutcome = Literal["won", "lost"]


def utc_now_str() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def normalize_company_name(name: str) -> str:
    cleaned = name.lower().strip()
    for suffix in (
        ", inc.",
        " inc.",
        " inc",
        ", llc",
        " llc",
        ", ltd.",
        " ltd.",
        " ltd",
        ", corp.",
        " corp.",
        " corp",
        " corporation",
        " technologies",
        " holdings",
    ):
        if cleaned.endswith(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
    return " ".join("".join(ch if ch.isalnum() or ch.isspace() else " " for ch in cleaned).split())


def compute_payload_hash(source_system: str, raw_payload: dict[str, Any]) -> str:
    canonical = json.dumps(raw_payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(f"{source_system}:{canonical}".encode()).hexdigest()


# ---------------------------------------------------------------------------
# SQLAlchemy 2.0 ORM Models (ANSI-compatible for SQLite now -> Supabase later)
# ---------------------------------------------------------------------------


class Base(DeclarativeBase):
    pass


class CompanyORM(Base):
    __tablename__ = "companies"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("cmp"))
    canonical_name: Mapped[str] = mapped_column(Text, nullable=False)
    normalized_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    domain: Mapped[str | None] = mapped_column(Text, unique=True, nullable=True)
    vertical: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    hq_city: Mapped[str | None] = mapped_column(Text, nullable=True)
    hq_state: Mapped[str | None] = mapped_column(Text, nullable=True)
    uei_or_ein: Mapped[str | None] = mapped_column(Text, nullable=True)
    employee_band: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)

    aliases: Mapped[list[CompanyAliasORM]] = relationship(
        back_populates="company", cascade="all, delete-orphan"
    )
    signals: Mapped[list[SignalEventORM]] = relationship(
        back_populates="company", cascade="all, delete-orphan"
    )
    windows: Mapped[list[BuyingWindowORM]] = relationship(
        back_populates="company", cascade="all, delete-orphan"
    )


class CompanyAliasORM(Base):
    __tablename__ = "company_aliases"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("als"))
    company_id: Mapped[str] = mapped_column(
        Text, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False
    )
    raw_name: Mapped[str] = mapped_column(Text, nullable=False)
    raw_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_system: Mapped[str] = mapped_column(Text, nullable=False)
    match_confidence: Mapped[float] = mapped_column(Float, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)

    company: Mapped[CompanyORM] = relationship(back_populates="aliases")


class SignalEventORM(Base):
    __tablename__ = "signal_events"
    __table_args__ = (
        CheckConstraint("length(trim(source_url)) > 0", name="ck_signal_source_url_nonempty"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("sig"))
    company_id: Mapped[str] = mapped_column(
        Text, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False
    )
    vertical: Mapped[str] = mapped_column(Text, nullable=False)
    signal_type: Mapped[str] = mapped_column(Text, nullable=False)
    event_date: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    raw_payload: Mapped[str] = mapped_column(Text, nullable=False)
    raw_payload_hash: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    ingested_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)

    company: Mapped[CompanyORM] = relationship(back_populates="signals")


class BuyingWindowORM(Base):
    __tablename__ = "buying_windows"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("win"))
    company_id: Mapped[str] = mapped_column(
        Text, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(Text, nullable=False)
    window_open_date: Mapped[str] = mapped_column(Text, nullable=False)
    window_close_date: Mapped[str] = mapped_column(Text, nullable=False)
    why_now: Mapped[str] = mapped_column(Text, nullable=False)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False)
    cited_event_ids: Mapped[str] = mapped_column(Text, nullable=False)  # JSON string[]
    decision_maker_roles: Mapped[str] = mapped_column(Text, nullable=False)  # JSON string[]
    created_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)
    updated_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)

    company: Mapped[CompanyORM] = relationship(back_populates="windows")
    traces: Mapped[list[ReasoningTraceORM]] = relationship(
        back_populates="window", cascade="all, delete-orphan"
    )


class ReasoningTraceORM(Base):
    __tablename__ = "reasoning_traces"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("trc"))
    buying_window_id: Mapped[str] = mapped_column(
        Text, ForeignKey("buying_windows.id", ondelete="CASCADE"), nullable=False
    )
    model_version: Mapped[str] = mapped_column(Text, nullable=False)
    input_event_ids: Mapped[str] = mapped_column(Text, nullable=False)  # JSON string[]
    step_by_step_logic: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)

    window: Mapped[BuyingWindowORM] = relationship(back_populates="traces")


class CrmDealORM(Base):
    __tablename__ = "crm_deals"

    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: new_id("crm"))
    company_name: Mapped[str] = mapped_column(Text, nullable=False)
    matched_company_id: Mapped[str | None] = mapped_column(
        Text, ForeignKey("companies.id", ondelete="SET NULL"), nullable=True
    )
    outcome: Mapped[str] = mapped_column(Text, nullable=False)
    close_date: Mapped[str] = mapped_column(Text, nullable=False)
    deal_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    uploaded_at: Mapped[str] = mapped_column(Text, nullable=False, default=utc_now_str)


# ---------------------------------------------------------------------------
# Strict Pydantic v2 Ingestion & LLM Structured Output Contracts
# ---------------------------------------------------------------------------


class SignalEventIn(BaseModel):
    company_name: str = Field(min_length=2)
    domain: str | None = None
    hq_city: str | None = None
    hq_state: str | None = None
    uei_or_ein: str | None = None
    vertical: Vertical
    source_system: str = Field(min_length=2)
    signal_type: str = Field(min_length=2)
    event_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str = Field(min_length=4, max_length=240)
    summary: str = Field(min_length=10)
    source_url: str
    raw_payload: dict[str, Any]

    @field_validator("source_url")
    @classmethod
    def validate_source_url(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned.startswith(("https://", "http://")):
            raise ValueError("source_url must be a valid http(s) URL")
        return cleaned


class BuyingWindowSynthesis(BaseModel):
    """Strict JSON schema enforced on Gemini when chaining signals into a buying window."""

    status: WindowStatus
    window_open_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    window_close_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    why_now: str = Field(min_length=20, max_length=600)
    confidence_score: float = Field(ge=0.0, le=1.0)
    cited_event_ids: list[str] = Field(min_length=1)
    decision_maker_roles: list[str] = Field(min_length=1, max_length=5)
    step_by_step_logic: str = Field(min_length=30)
