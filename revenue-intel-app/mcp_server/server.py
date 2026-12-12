from __future__ import annotations

import json
import logging
import sys
from pathlib import Path
from typing import Any

from fastmcp import FastMCP
from sqlalchemy import func, select

# Keep stdout 100% clean for MCP JSON-RPC frames; route all logs to stderr
logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")

REPO_ROOT = Path(__file__).resolve().parent.parent
PIPELINE_DIR = REPO_ROOT / "pipeline"
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import get_session
from models import (
    BuyingWindowORM,
    CompanyAliasORM,
    CompanyORM,
    ReasoningTraceORM,
    SignalEventORM,
)

mcp = FastMCP("revenue-intel")


def _safe_json_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return [str(x) for x in parsed] if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


@mcp.tool()
def search_buying_windows(
    vertical: str | None = None,
    status: str = "open",
    min_confidence: float = 0.70,
    limit: int = 10,
) -> dict[str, Any]:
    """
    Search active B2B buying windows ranked by confidence score.
    Args:
        vertical: Optional filter ('healthcare', 'tech_infra', or 'public_infra').
        status: Window status filter ('open', 'closing', 'closed', or 'all').
        min_confidence: Minimum confidence threshold between 0.0 and 1.0.
        limit: Max results to return (1 to 50).
    """
    safe_limit = max(1, min(50, limit))
    with get_session() as session:
        stmt = (
            select(BuyingWindowORM, CompanyORM)
            .join(CompanyORM, CompanyORM.id == BuyingWindowORM.company_id)
            .where(BuyingWindowORM.confidence_score >= min_confidence)
        )
        if vertical and vertical.strip().lower() != "all":
            stmt = stmt.where(CompanyORM.vertical == vertical.strip().lower())
        if status and status.strip().lower() != "all":
            stmt = stmt.where(BuyingWindowORM.status == status.strip().lower())

        stmt = stmt.order_by(BuyingWindowORM.confidence_score.desc(), BuyingWindowORM.updated_at.desc()).limit(safe_limit)
        rows = session.execute(stmt).all()

        results = []
        for win, comp in rows:
            results.append(
                {
                    "window_id": win.id,
                    "company_id": comp.id,
                    "company_name": comp.canonical_name,
                    "domain": comp.domain,
                    "vertical": comp.vertical,
                    "location": f"{comp.hq_city or ''}, {comp.hq_state or ''}".strip(", ") or None,
                    "status": win.status,
                    "window_open_date": win.window_open_date,
                    "window_close_date": win.window_close_date,
                    "confidence_score": win.confidence_score,
                    "why_now": win.why_now,
                    "decision_maker_roles": _safe_json_list(win.decision_maker_roles),
                    "cited_event_ids": _safe_json_list(win.cited_event_ids),
                }
            )

    return {"count": len(results), "windows": results}


@mcp.tool()
def get_account_dossier(company_id: str) -> dict[str, Any]:
    """
    Retrieve a complete account dossier including resolved aliases, chronological
    cited public-record signals (with source_url), active buying windows, and trace IDs.
    """
    with get_session() as session:
        comp = session.get(CompanyORM, company_id)
        if comp is None:
            return {"error": f"Company '{company_id}' not found."}

        aliases = session.scalars(
            select(CompanyAliasORM).where(CompanyAliasORM.company_id == company_id)
        ).all()
        signals = session.scalars(
            select(SignalEventORM)
            .where(SignalEventORM.company_id == company_id)
            .order_by(SignalEventORM.event_date.desc())
        ).all()
        windows = session.scalars(
            select(BuyingWindowORM)
            .where(BuyingWindowORM.company_id == company_id)
            .order_by(BuyingWindowORM.confidence_score.desc())
        ).all()

        return {
            "company": {
                "id": comp.id,
                "canonical_name": comp.canonical_name,
                "domain": comp.domain,
                "vertical": comp.vertical,
                "hq_city": comp.hq_city,
                "hq_state": comp.hq_state,
                "uei_or_ein": comp.uei_or_ein,
            },
            "aliases": [
                {
                    "raw_name": a.raw_name,
                    "source_system": a.source_system,
                    "match_confidence": a.match_confidence,
                }
                for a in aliases
            ],
            "buying_windows": [
                {
                    "window_id": w.id,
                    "status": w.status,
                    "window_open_date": w.window_open_date,
                    "window_close_date": w.window_close_date,
                    "confidence_score": w.confidence_score,
                    "why_now": w.why_now,
                    "decision_maker_roles": _safe_json_list(w.decision_maker_roles),
                    "cited_event_ids": _safe_json_list(w.cited_event_ids),
                }
                for w in windows
            ],
            "evidence_timeline": [
                {
                    "event_id": s.id,
                    "event_date": s.event_date,
                    "signal_type": s.signal_type,
                    "title": s.title,
                    "summary": s.summary,
                    "source_url": s.source_url,
                }
                for s in signals
            ],
        }


@mcp.tool()
def get_reasoning_trace(window_id: str) -> dict[str, Any]:
    """
    Return the auditable reasoning trace, model version, token count, and exact
    source URLs backing a specific buying window prediction.
    """
    with get_session() as session:
        win = session.get(BuyingWindowORM, window_id)
        if win is None:
            return {"error": f"BuyingWindow '{window_id}' not found."}

        traces = session.scalars(
            select(ReasoningTraceORM)
            .where(ReasoningTraceORM.buying_window_id == window_id)
            .order_by(ReasoningTraceORM.created_at.desc())
        ).all()

        cited_ids = _safe_json_list(win.cited_event_ids)
        cited_events = session.scalars(
            select(SignalEventORM).where(SignalEventORM.id.in_(cited_ids))
        ).all() if cited_ids else []

        return {
            "window_id": win.id,
            "company_id": win.company_id,
            "why_now": win.why_now,
            "confidence_score": win.confidence_score,
            "traces": [
                {
                    "trace_id": t.id,
                    "model_version": t.model_version,
                    "token_count": t.token_count,
                    "input_event_ids": _safe_json_list(t.input_event_ids),
                    "step_by_step_logic": t.step_by_step_logic,
                    "created_at": t.created_at,
                }
                for t in traces
            ],
            "verified_sources": [
                {
                    "event_id": e.id,
                    "event_date": e.event_date,
                    "title": e.title,
                    "source_url": e.source_url,
                }
                for e in cited_events
            ],
        }


@mcp.tool()
def get_market_pulse() -> dict[str, Any]:
    """
    Return high-level signal and open buying-window coverage across all verticals.
    """
    with get_session() as session:
        rows = session.execute(
            select(
                CompanyORM.vertical,
                func.count(func.distinct(CompanyORM.id)).label("companies"),
                func.count(func.distinct(SignalEventORM.id)).label("signals"),
                func.count(func.distinct(BuyingWindowORM.id)).label("windows"),
            )
            .outerjoin(SignalEventORM, SignalEventORM.company_id == CompanyORM.id)
            .outerjoin(BuyingWindowORM, BuyingWindowORM.company_id == CompanyORM.id)
            .group_by(CompanyORM.vertical)
        ).all()

    return {
        "verticals": {
            vertical: {"companies": companies, "signals": signals, "buying_windows": windows}
            for vertical, companies, signals, windows in rows
        }
    }


if __name__ == "__main__":
    mcp.run()
