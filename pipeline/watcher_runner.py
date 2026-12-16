from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select, text

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import IS_SQLITE, get_session, init_db
from models import BuyingWindowORM, CompanyORM, ReasoningTraceORM, SignalEventORM
from notifier import build_slack_blocks, build_webhook_payload, sign_payload

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("watcher_runner")


def _ensure_watcher_table(session) -> None:
    default_ts = (
        "(datetime('now'))"
        if IS_SQLITE
        else "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')"
    )
    session.execute(
        text(
            f"""
            CREATE TABLE IF NOT EXISTS watcher_rules (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              natural_language_prompt TEXT NOT NULL,
              compiled_spec_json TEXT NOT NULL,
              delivery_channel TEXT NOT NULL DEFAULT 'none',
              delivery_target TEXT,
              is_active INTEGER NOT NULL DEFAULT 1,
              match_count INTEGER NOT NULL DEFAULT 0,
              last_evaluated_at TEXT,
              created_at TEXT NOT NULL DEFAULT {default_ts}
            )
            """
        )
    )


def evaluate_spec_in_python(session, spec: dict[str, Any]) -> list[tuple[CompanyORM, BuyingWindowORM, list[SignalEventORM]]]:
    verticals = spec.get("verticals") or ["healthcare", "tech_infra", "public_infra"]
    statuses = spec.get("statuses") or ["open", "closing"]
    min_conf = float(spec.get("minConfidence", 0.7))
    min_signals = max(1, int(spec.get("minSignalCount", 1)))
    max_days = int(spec.get("maxDaysSinceLatestSignal", 180))
    allowed_states = {str(s).strip().upper() for s in (spec.get("states") or []) if s}
    allowed_sig_types = {str(s).strip().lower() for s in (spec.get("signalTypes") or []) if s}
    keywords = [str(k).strip().lower() for k in (spec.get("keywords") or []) if k]

    rows = session.execute(
        select(BuyingWindowORM, CompanyORM)
        .join(CompanyORM, CompanyORM.id == BuyingWindowORM.company_id)
        .where(
            CompanyORM.vertical.in_(verticals),
            BuyingWindowORM.status.in_(statuses),
            BuyingWindowORM.confidence_score >= min_conf,
        )
        .order_by(BuyingWindowORM.confidence_score.desc(), BuyingWindowORM.updated_at.desc())
    ).all()

    today = date.today()
    matches: list[tuple[CompanyORM, BuyingWindowORM, list[SignalEventORM]]] = []

    for win, comp in rows:
        if allowed_states and (comp.hq_state or "").strip().upper() not in allowed_states:
            continue

        signals = list(
            session.scalars(
                select(SignalEventORM)
                .where(SignalEventORM.company_id == comp.id)
                .order_by(SignalEventORM.event_date.desc())
            ).all()
        )
        if len(signals) < min_signals:
            continue

        if signals and max_days > 0:
            latest_dt = date.fromisoformat(signals[0].event_date[:10])
            if (today - latest_dt).days > max_days:
                continue

        if allowed_sig_types and not any(
            s.signal_type.lower() in allowed_sig_types for s in signals
        ):
            continue

        if keywords:
            haystack = " ".join(
                [comp.canonical_name, comp.domain or "", win.why_now]
                + [f"{s.title} {s.summary}" for s in signals]
            ).lower()
            if not any(kw in haystack for kw in keywords):
                continue

        matches.append((comp, win, signals))

    return matches


def run_watchers(dispatch: bool = False, webhook_secret: str | None = None) -> None:
    init_db()
    secret = (webhook_secret or os.getenv("WEBHOOK_SIGNING_SECRET", "")).strip() or "local-dev-secret"
    now_iso = datetime.now(UTC).isoformat()

    with get_session() as session:
        _ensure_watcher_table(session)
        rule_rows = session.execute(
            text(
                "SELECT id, name, compiled_spec_json, delivery_channel, delivery_target "
                "FROM watcher_rules WHERE is_active = 1 ORDER BY created_at DESC"
            )
        ).mappings().all()

        print(f"\n=== Phase 8 Autonomous Watcher Runner ({len(rule_rows)} active rules) ===")
        for r in rule_rows:
            spec = json.loads(r["compiled_spec_json"])
            matches = evaluate_spec_in_python(session, spec)

            session.execute(
                text("UPDATE watcher_rules SET match_count = :cnt, last_evaluated_at = :ts WHERE id = :rid"),
                {"cnt": len(matches), "ts": now_iso, "rid": r["id"]},
            )
            print(f"  [{r['id']}] {r['name']} -> {len(matches)} live match(es)")

            if dispatch and matches and r["delivery_channel"] in ("slack", "webhook") and r["delivery_target"]:
                comp, win, sigs = matches[0]
                trace = session.scalar(
                    select(ReasoningTraceORM).where(ReasoningTraceORM.buying_window_id == win.id)
                )
                payload = build_webhook_payload(comp, win, sigs, trace)
                with httpx.Client(timeout=15.0) as client:
                    if r["delivery_channel"] == "slack":
                        resp = client.post(r["delivery_target"], json=build_slack_blocks(payload))
                        print(f"      -> Dispatched top match to Slack (HTTP {resp.status_code})")
                    else:
                        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
                        resp = client.post(
                            r["delivery_target"],
                            content=raw,
                            headers={
                                "Content-Type": "application/json",
                                "X-SignalLedger-Event": "watcher.matched",
                                "X-SignalLedger-Signature": sign_payload(raw, secret),
                            },
                        )
                        print(f"      -> Dispatched top match to Webhook (HTTP {resp.status_code})")
        print()


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate all active BYOS watcher rules in data/local.db.")
    parser.add_argument("--dispatch", action="store_true", help="Send top match to configured Slack/Webhook targets.")
    args = parser.parse_args()
    run_watchers(dispatch=args.dispatch)


if __name__ == "__main__":
    main()
