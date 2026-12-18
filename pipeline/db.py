from __future__ import annotations

import hashlib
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


def _chunked(items: list[Any], size: int = 500) -> Iterator[list[Any]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def get_raw_psycopg_connection():
    """Returns a direct psycopg3 connection for high-throughput batched executemany upserts."""
    if IS_SQLITE:
        raise RuntimeError("get_raw_psycopg_connection requires a Postgres DATABASE_URL.")
    import psycopg

    conninfo = DATABASE_URL.replace("postgresql+psycopg://", "postgresql://", 1)
    kwargs: dict[str, Any] = {"autocommit": False}
    if IS_TX_POOLER:
        kwargs["prepare_threshold"] = None
    return psycopg.connect(conninfo, **kwargs)


def upsert_company_and_signal(
    session: Session, event_in: SignalEventIn
) -> tuple[CompanyORM, SignalEventORM | None]:
    """
    Idempotently inserts a dated signal event (single-row SQLAlchemy helper for SQLite/tests).
    Returns (company, signal_event) or (company, None) if an identical payload hash already exists.
    """
    payload_hash = compute_payload_hash(event_in.source_system, event_in.raw_payload)
    existing_sig = session.scalar(
        select(SignalEventORM).where(SignalEventORM.raw_payload_hash == payload_hash)
    )
    if existing_sig is not None:
        company = session.get(CompanyORM, existing_sig.company_id)
        return company, None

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


def batch_upsert_companies_and_signals(
    events: list[SignalEventIn],
    chunk_size: int = 500,
    use_llm: bool = False,
) -> dict[str, int]:
    """
    Resolves all incoming SignalEventIn rows through pipeline/resolver.py (6 blocking keys,
    5 precision guards, Tier-3 Gemini gate) and executes batched upserts (chunks of 500)
    with ON CONFLICT DO UPDATE via psycopg so there are zero N+1 DB round-trips.
    """
    if not events:
        return {"fetched": 0, "inserted": 0, "updated": 0, "duplicates_skipped": 0, "companies_touched": 0}

    if IS_SQLITE:
        inserted = 0
        dupes = 0
        touched_ids: set[str] = set()
        with get_session() as session:
            for ev in events:
                comp, created = upsert_company_and_signal(session, ev)
                touched_ids.add(comp.id)
                if created is None:
                    dupes += 1
                else:
                    inserted += 1
        return {
            "fetched": len(events),
            "inserted": inserted,
            "updated": 0,
            "duplicates_skipped": dupes,
            "companies_touched": len(touched_ids),
        }

    # Lazy import avoids circular dependency with pipeline/resolver.py
    from resolver import (
        EntityCandidate,
        EntityResolver,
        canonicalize_name,
        compute_blocking_keys,
        normalize_domain,
        normalize_uei,
    )

    resolver = EntityResolver(use_llm=use_llm)
    target_verticals = sorted({ev.vertical for ev in events})
    now_str = utc_now_str()

    with get_raw_psycopg_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, canonical_name, normalized_name, domain, vertical, hq_city, hq_state, uei_or_ein
                FROM public.companies
                WHERE vertical = ANY(%s)
                """,
                (target_verticals,),
            )
            comp_rows = cur.fetchall()

            cur.execute(
                """
                SELECT raw_payload_hash, id
                FROM public.signal_events
                WHERE vertical = ANY(%s)
                """,
                (target_verticals,),
            )
            existing_hash_to_id = {str(r[0]): str(r[1]) for r in cur.fetchall()}

        # Build in-memory inverted blocking index using EntityResolver rules
        company_records: dict[str, dict[str, Any]] = {}
        domain_to_cid: dict[str, str] = {}
        uei_to_cid: dict[str, str] = {}
        norm_to_cid: dict[tuple[str, str], str] = {}
        blocks: dict[str, list[tuple[str, EntityCandidate]]] = {}

        def _index_company(cid: str, cand: EntityCandidate, created_flag: bool) -> None:
            dom = normalize_domain(cand.domain)
            uei = normalize_uei(cand.uei_or_ein)
            canon = canonicalize_name(cand.name) or normalize_company_name(cand.name)
            company_records[cid] = {
                "id": cid,
                "canonical_name": cand.name,
                "normalized_name": normalize_company_name(cand.name),
                "domain": dom,
                "vertical": cand.vertical,
                "hq_city": cand.hq_city,
                "hq_state": cand.hq_state,
                "uei_or_ein": uei,
                "created_at": now_str,
                "updated_at": now_str,
                "_dirty": created_flag,
            }
            if dom and dom not in domain_to_cid:
                domain_to_cid[dom] = cid
            if uei and uei not in uei_to_cid:
                uei_to_cid[uei] = cid
            if canon:
                norm_to_cid.setdefault((cand.vertical, canon), cid)
            for key in compute_blocking_keys(cand):
                if ":st:" in key:
                    continue
                blocks.setdefault(key, []).append((cid, cand))

        for cid, cname, _nnorm, cdom, cvert, ccity, cstate, cuei in comp_rows:
            _index_company(
                str(cid),
                EntityCandidate(
                    id=str(cid),
                    name=str(cname),
                    vertical=str(cvert),
                    domain=cdom,
                    uei_or_ein=cuei,
                    hq_city=ccity,
                    hq_state=cstate,
                ),
                created_flag=False,
            )

        aliases_by_id: dict[str, tuple[str, str, str | None, str, float, str]] = {}
        signals_by_hash: dict[str, tuple[str, str, str, str, str, str, str, str, str, str, str]] = {}
        touched_cids: set[str] = set()
        inserted_new = 0
        updated_existing = 0

        for ev in events:
            payload_hash = compute_payload_hash(ev.source_system, ev.raw_payload)
            dom = normalize_domain(ev.domain)
            uei = normalize_uei(ev.uei_or_ein)
            canon = canonicalize_name(ev.company_name) or normalize_company_name(ev.company_name)
            ev_cand = EntityCandidate(
                name=ev.company_name.strip(),
                vertical=ev.vertical,
                domain=dom,
                uei_or_ein=uei,
                hq_city=ev.hq_city,
                hq_state=ev.hq_state,
                source_system=ev.source_system,
            )

            matched_cid: str | None = None
            match_conf = 1.0

            if dom and dom in domain_to_cid:
                matched_cid = domain_to_cid[dom]
            elif uei and uei in uei_to_cid:
                matched_cid = uei_to_cid[uei]
            elif canon and (ev.vertical, canon) in norm_to_cid:
                matched_cid = norm_to_cid[(ev.vertical, canon)]
            else:
                seen_cids: set[str] = set()
                best_score = 0.0
                for bk in compute_blocking_keys(ev_cand):
                    if ":st:" in bk:
                        continue
                    for cand_cid, existing_cand in blocks.get(bk, ()):
                        if cand_cid in seen_cids or existing_cand.vertical != ev_cand.vertical:
                            continue
                        seen_cids.add(cand_cid)
                        res = resolver.resolve_pair(ev_cand, existing_cand)
                        if res.is_match and res.score > best_score:
                            best_score = res.score
                            matched_cid = cand_cid
                            match_conf = res.confidence
                            if res.tier == "tier1_exact":
                                break
                    if best_score >= 0.99:
                        break

            if matched_cid is None:
                digest = hashlib.sha256(f"{ev.vertical}:{canon or ev.company_name.lower()}".encode()).hexdigest()
                matched_cid = f"cmp_{digest[:16]}"
                while matched_cid in company_records:
                    digest = hashlib.sha256(digest.encode()).hexdigest()
                    matched_cid = f"cmp_{digest[:16]}"
                ev_cand_with_id = ev_cand.model_copy(update={"id": matched_cid})
                _index_company(matched_cid, ev_cand_with_id, created_flag=True)
            else:
                rec = company_records[matched_cid]
                if not rec["domain"] and dom and dom not in domain_to_cid:
                    rec["domain"] = dom
                    domain_to_cid[dom] = matched_cid
                    rec["_dirty"] = True
                if not rec["hq_city"] and ev.hq_city:
                    rec["hq_city"] = ev.hq_city
                    rec["_dirty"] = True
                if not rec["hq_state"] and ev.hq_state:
                    rec["hq_state"] = ev.hq_state
                    rec["_dirty"] = True
                if not rec["uei_or_ein"] and uei and uei not in uei_to_cid:
                    rec["uei_or_ein"] = uei
                    uei_to_cid[uei] = matched_cid
                    rec["_dirty"] = True

            touched_cids.add(matched_cid)

            alias_digest = hashlib.sha256(
                f"{matched_cid}:{ev.company_name.strip().lower()}".encode()
            ).hexdigest()[:16]
            alias_id = f"als_{alias_digest}"
            raw_addr = f"{ev.hq_city or ''}, {ev.hq_state or ''}".strip(", ") or None
            aliases_by_id[alias_id] = (
                alias_id,
                matched_cid,
                ev.company_name.strip(),
                raw_addr,
                ev.source_system,
                round(float(match_conf), 4),
                now_str,
            )

            sig_id = existing_hash_to_id.get(payload_hash) or f"sig_{payload_hash[:16]}"
            if payload_hash not in signals_by_hash:
                if payload_hash in existing_hash_to_id:
                    updated_existing += 1
                else:
                    inserted_new += 1

            signals_by_hash[payload_hash] = (
                sig_id,
                matched_cid,
                ev.vertical,
                ev.signal_type,
                ev.event_date,
                ev.title,
                ev.summary,
                ev.source_url,
                json.dumps(ev.raw_payload, default=str),
                payload_hash,
                now_str,
            )

        dirty_companies = [
            (
                r["id"],
                r["canonical_name"],
                r["normalized_name"],
                r["domain"],
                r["vertical"],
                r["hq_city"],
                r["hq_state"],
                r["uei_or_ein"],
                r["created_at"],
                now_str,
            )
            for r in company_records.values()
            if r["_dirty"]
        ]
        alias_rows = list(aliases_by_id.values())
        signal_rows = list(signals_by_hash.values())

        with conn.cursor() as cur:
            for batch in _chunked(dirty_companies, chunk_size):
                cur.executemany(
                    """
                    INSERT INTO public.companies (
                      id, canonical_name, normalized_name, domain, vertical,
                      hq_city, hq_state, uei_or_ein, created_at, updated_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                      canonical_name = EXCLUDED.canonical_name,
                      normalized_name = EXCLUDED.normalized_name,
                      domain = COALESCE(public.companies.domain, EXCLUDED.domain),
                      hq_city = COALESCE(public.companies.hq_city, EXCLUDED.hq_city),
                      hq_state = COALESCE(public.companies.hq_state, EXCLUDED.hq_state),
                      uei_or_ein = COALESCE(public.companies.uei_or_ein, EXCLUDED.uei_or_ein),
                      updated_at = EXCLUDED.updated_at
                    """,
                    batch,
                )

            for batch in _chunked(alias_rows, chunk_size):
                cur.executemany(
                    """
                    INSERT INTO public.company_aliases (
                      id, company_id, raw_name, raw_address, source_system, match_confidence, created_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                      match_confidence = GREATEST(public.company_aliases.match_confidence, EXCLUDED.match_confidence)
                    """,
                    batch,
                )

            for batch in _chunked(signal_rows, chunk_size):
                cur.executemany(
                    """
                    INSERT INTO public.signal_events (
                      id, company_id, vertical, signal_type, event_date, title,
                      summary, source_url, raw_payload, raw_payload_hash, ingested_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (raw_payload_hash) DO UPDATE SET
                      title = EXCLUDED.title,
                      summary = EXCLUDED.summary,
                      source_url = EXCLUDED.source_url,
                      ingested_at = EXCLUDED.ingested_at
                    """,
                    batch,
                )
        conn.commit()

    return {
        "fetched": len(events),
        "inserted": inserted_new,
        "updated": updated_existing,
        "duplicates_skipped": len(events) - len(signal_rows),
        "companies_touched": len(touched_cids),
    }


def batch_upsert_buying_windows(
    records: list[dict[str, Any]],
    chunk_size: int = 500,
) -> int:
    """
    Persists pre-verified BuyingWindow + ReasoningTrace records via batched psycopg
    executemany upserts (chunks of 500, ON CONFLICT DO UPDATE) with zero N+1 round-trips.
    """
    if not records:
        return 0
    if IS_SQLITE:
        raise RuntimeError("batch_upsert_buying_windows is intended for Postgres.")

    now_str = utc_now_str()
    win_rows: list[tuple[Any, ...]] = []
    trace_rows: list[tuple[Any, ...]] = []

    for rec in records:
        win_id = str(rec["window_id"])
        trace_id = str(rec["trace_id"])
        syn: BuyingWindowSynthesis = rec["synthesis"]
        cited_json = json.dumps(syn.cited_event_ids)
        roles_json = json.dumps(syn.decision_maker_roles)

        win_rows.append(
            (
                win_id,
                str(rec["company_id"]),
                syn.status,
                syn.window_open_date,
                syn.window_close_date,
                syn.why_now,
                float(syn.confidence_score),
                cited_json,
                roles_json,
                now_str,
                now_str,
            )
        )
        trace_rows.append(
            (
                trace_id,
                win_id,
                str(rec["model_version"]),
                cited_json,
                syn.step_by_step_logic,
                int(rec.get("token_count", 0)),
                now_str,
            )
        )

    with get_raw_psycopg_connection() as conn:
        with conn.cursor() as cur:
            for batch in _chunked(win_rows, chunk_size):
                cur.executemany(
                    """
                    INSERT INTO public.buying_windows (
                      id, company_id, status, window_open_date, window_close_date,
                      why_now, confidence_score, cited_event_ids, decision_maker_roles,
                      created_at, updated_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                      status = EXCLUDED.status,
                      window_open_date = EXCLUDED.window_open_date,
                      window_close_date = EXCLUDED.window_close_date,
                      why_now = EXCLUDED.why_now,
                      confidence_score = EXCLUDED.confidence_score,
                      cited_event_ids = EXCLUDED.cited_event_ids,
                      decision_maker_roles = EXCLUDED.decision_maker_roles,
                      updated_at = EXCLUDED.updated_at
                    """,
                    batch,
                )

            for batch in _chunked(trace_rows, chunk_size):
                cur.executemany(
                    """
                    INSERT INTO public.reasoning_traces (
                      id, buying_window_id, model_version, input_event_ids,
                      step_by_step_logic, token_count, created_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                      model_version = EXCLUDED.model_version,
                      input_event_ids = EXCLUDED.input_event_ids,
                      step_by_step_logic = EXCLUDED.step_by_step_logic,
                      token_count = EXCLUDED.token_count
                    """,
                    batch,
                )
        conn.commit()

    return len(win_rows)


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
