from __future__ import annotations

import json
import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from models import (
    Base,
    BuyingWindowORM,
    BuyingWindowSynthesis,
    CompanyAliasORM,
    CompanyORM,
    ReasoningTraceORM,
    SignalEventIn,
    SignalEventORM,
    compute_payload_hash,
    normalize_company_name,
    utc_now_str,
)
from sqlalchemy import create_engine, event, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

REPO_ROOT = Path(__file__).resolve().parent.parent


def _resolve_database_url() -> str:
    raw = os.getenv("DATABASE_URL", "").strip()
    if raw.startswith("postgres://"):
        raw = "postgresql+psycopg://" + raw.removeprefix("postgres://")
    elif raw.startswith("postgresql://"):
        raw = "postgresql+psycopg://" + raw.removeprefix("postgresql://")

    if raw and not raw.startswith("sqlite:///./"):
        return raw
    if raw.startswith("sqlite:///./"):
        rel_path = raw.removeprefix("sqlite:///./")
        return f"sqlite:///{(REPO_ROOT / rel_path).resolve()}"
    return f"sqlite:///{(REPO_ROOT / 'data' / 'local.db').resolve()}"


DATABASE_URL = _resolve_database_url()
IS_SQLITE = DATABASE_URL.startswith("sqlite:")
IS_TX_POOLER = ":6543/" in DATABASE_URL

engine_kwargs: dict[str, Any] = {"future": True, "pool_pre_ping": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
elif IS_TX_POOLER:
    # Supavisor Transaction Mode (port 6543) requires NullPool + disabled prepared statements
    engine_kwargs["poolclass"] = NullPool
    engine_kwargs["connect_args"] = {"prepare_threshold": None}
else:
    # Supavisor Session Mode (port 5432) — ideal for GitHub Actions & local Python workers
    engine_kwargs["pool_size"] = 3
    engine_kwargs["max_overflow"] = 2

engine: Engine = create_engine(DATABASE_URL, **engine_kwargs)

if IS_SQLITE:

    @event.listens_for(engine, "connect")
    def _configure_sqlite(dbapi_conn, _connection_record) -> None:
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA journal_mode = WAL;")
        cursor.execute("PRAGMA foreign_keys = ON;")
        cursor.execute("PRAGMA busy_timeout = 5000;")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


@contextmanager
def get_session() -> Iterator[Session]:
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def upsert_company_and_signal(
    session: Session, event_in: SignalEventIn
) -> tuple[CompanyORM, SignalEventORM | None]:
    """
    Idempotently inserts a dated signal event. Returns (company, signal_event)
    or (company, None) if an identical payload hash was already ingested.
    """
    payload_hash = compute_payload_hash(event_in.source_system, event_in.raw_payload)
    existing_sig = session.scalar(
        select(SignalEventORM).where(SignalEventORM.raw_payload_hash == payload_hash)
    )
    if existing_sig is not None:
        company = session.get(CompanyORM, existing_sig.company_id)
        return company, None  # Duplicate safely skipped

    norm_name = normalize_company_name(event_in.company_name)
    company: CompanyORM | None = None

    if event_in.domain:
        company = session.scalar(
            select(CompanyORM).where(CompanyORM.domain == event_in.domain.lower().strip())
        )
    if company is None and event_in.uei_or_ein:
        company = session.scalar(
            select(CompanyORM).where(CompanyORM.uei_or_ein == event_in.uei_or_ein.strip())
        )
    if company is None:
        company = session.scalar(
            select(CompanyORM).where(
                CompanyORM.normalized_name == norm_name,
                CompanyORM.vertical == event_in.vertical,
            )
        )

    if company is None:
        company = CompanyORM(
            canonical_name=event_in.company_name.strip(),
            normalized_name=norm_name,
            domain=event_in.domain.lower().strip() if event_in.domain else None,
            vertical=event_in.vertical,
            hq_city=event_in.hq_city,
            hq_state=event_in.hq_state,
            uei_or_ein=event_in.uei_or_ein,
        )
        session.add(company)
        session.flush()
        session.add(
            CompanyAliasORM(
                company_id=company.id,
                raw_name=event_in.company_name.strip(),
                raw_address=f"{event_in.hq_city or ''}, {event_in.hq_state or ''}".strip(", ")
                or None,
                source_system=event_in.source_system,
                match_confidence=1.0,
            )
        )

    signal = SignalEventORM(
        company_id=company.id,
        vertical=event_in.vertical,
        signal_type=event_in.signal_type,
        event_date=event_in.event_date,
        title=event_in.title,
        summary=event_in.summary,
        source_url=event_in.source_url,
        raw_payload=json.dumps(event_in.raw_payload, default=str),
        raw_payload_hash=payload_hash,
    )
    session.add(signal)
    session.flush()
    return company, signal


def persist_buying_window(
    session: Session,
    company_id: str,
    synthesis: BuyingWindowSynthesis,
    model_version: str,
    token_count: int = 0,
) -> tuple[BuyingWindowORM, ReasoningTraceORM]:
    """
    Hard citation gate: verifies every cited_event_id belongs to company_id
    before writing the BuyingWindow and its audit ReasoningTrace.
    """
    valid_ids = set(
        session.scalars(
            select(SignalEventORM.id).where(
                SignalEventORM.company_id == company_id,
                SignalEventORM.id.in_(synthesis.cited_event_ids),
            )
        ).all()
    )
    missing = set(synthesis.cited_event_ids) - valid_ids
    if missing:
        raise ValueError(
            f"Hallucination guard triggered — invalid cited_event_ids: {sorted(missing)}"
        )

    window = BuyingWindowORM(
        company_id=company_id,
        status=synthesis.status,
        window_open_date=synthesis.window_open_date,
        window_close_date=synthesis.window_close_date,
        why_now=synthesis.why_now,
        confidence_score=synthesis.confidence_score,
        cited_event_ids=json.dumps(synthesis.cited_event_ids),
        decision_maker_roles=json.dumps(synthesis.decision_maker_roles),
        updated_at=utc_now_str(),
    )
    session.add(window)
    session.flush()

    trace = ReasoningTraceORM(
        buying_window_id=window.id,
        model_version=model_version,
        input_event_ids=json.dumps(synthesis.cited_event_ids),
        step_by_step_logic=synthesis.step_by_step_logic,
        token_count=token_count,
    )
    session.add(trace)
    session.flush()
    return window, trace
