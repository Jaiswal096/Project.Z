from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import logging
import os
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))


def _load_dotenv_local() -> None:
    env_file = REPO_ROOT / ".env.local"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ and value != "REPLACE_WITH_YOUR_KEY":
            os.environ[key] = value


_load_dotenv_local()

from db import get_session, init_db
from models import BuyingWindowORM, CompanyORM, ReasoningTraceORM, SignalEventORM

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("notifier")

LEDGER_PATH = REPO_ROOT / "data" / "dispatched_windows.json"
DEFAULT_APP_URL = os.getenv("NEXT_PUBLIC_APP_URL", "http://localhost:3000").rstrip("/")


def _safe_json_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return [str(x) for x in parsed] if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _load_dispatched_ids() -> set[str]:
    if not LEDGER_PATH.exists():
        return set()
    try:
        data = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
        return set(data.get("window_ids", []))
    except (json.JSONDecodeError, OSError):
        return set()


def _save_dispatched_ids(ids: set[str]) -> None:
    LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
    LEDGER_PATH.write_text(
        json.dumps({"window_ids": sorted(ids), "updated_at": int(time.time())}, indent=2),
        encoding="utf-8",
    )


def build_webhook_payload(
    company: CompanyORM,
    window: BuyingWindowORM,
    signals: list[SignalEventORM],
    trace: ReasoningTraceORM | None,
    app_url: str = DEFAULT_APP_URL,
) -> dict[str, Any]:
    return {
        "event": "buying_window.opened",
        "timestamp": int(time.time()),
        "account": {
            "id": company.id,
            "canonical_name": company.canonical_name,
            "domain": company.domain,
            "vertical": company.vertical,
            "location": ", ".join(p for p in (company.hq_city, company.hq_state) if p) or None,
            "uei_or_ein": company.uei_or_ein,
            "dossier_url": f"{app_url}/dashboard/prospects/{company.id}",
        },
        "buying_window": {
            "id": window.id,
            "status": window.status,
            "confidence_score": window.confidence_score,
            "window_open_date": window.window_open_date,
            "window_close_date": window.window_close_date,
            "why_now": window.why_now,
            "decision_maker_roles": _safe_json_list(window.decision_maker_roles),
        },
        "verified_signals": [
            {
                "id": s.id,
                "event_date": s.event_date,
                "signal_type": s.signal_type,
                "title": s.title,
                "source_url": s.source_url,
            }
            for s in signals[:5]
        ],
        "audit_trace": (
            {
                "trace_id": trace.id,
                "model_version": trace.model_version,
                "token_count": trace.token_count,
            }
            if trace
            else None
        ),
    }


def build_slack_blocks(payload: dict[str, Any]) -> dict[str, Any]:
    acc = payload["account"]
    win = payload["buying_window"]
    signals = payload["verified_signals"]
    conf_pct = round(float(win["confidence_score"]) * 100)
    roles_str = ", ".join(win["decision_maker_roles"][:3]) or "VP of Operations"

    evidence_lines = [
        f"• `{s['event_date']}` *{s['signal_type']}* — <{s['source_url']}|{s['title'][:95]}>"
        for s in signals[:3]
    ]

    return {
        "text": f"[{conf_pct}%] Buying Window Open: {acc['canonical_name']} ({acc['vertical']})",
        "blocks": [
            {
                "type": "header",
                "text": {
                    "type": "plain_text",
                    "text": f"Buying Window Open: {acc['canonical_name']}",
                    "emoji": False,
                },
            },
            {
                "type": "context",
                "elements": [
                    {
                        "type": "mrkdwn",
                        "text": (
                            f"*Vertical:* `{acc['vertical']}`  |  "
                            f"*Confidence:* `{conf_pct}%`  |  "
                            f"*Closes:* `{win['window_close_date']}`"
                        ),
                    }
                ],
            },
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": f"*Why Now*\n{win['why_now']}",
                },
            },
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": "*Verified Public Records*\n" + ("\n".join(evidence_lines) or "No linked signals."),
                },
            },
            {
                "type": "section",
                "fields": [
                    {"type": "mrkdwn", "text": f"*Target Committee*\n{roles_str}"},
                    {"type": "mrkdwn", "text": f"*Dossier & Trace*\n<{acc['dossier_url']}|Open Account Dossier>"},
                ],
            },
            {"type": "divider"},
        ],
    }


def sign_payload(raw_body: bytes, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def dispatch_alerts(
    slack_url: str | None,
    webhook_url: str | None,
    webhook_secret: str,
    vertical: str | None = None,
    min_confidence: float = 0.80,
    limit: int = 5,
    ignore_history: bool = False,
    dry_run: bool = False,
) -> list[dict[str, Any]]:
    init_db()
    already_sent = set() if ignore_history else _load_dispatched_ids()
    dispatched_now: list[dict[str, Any]] = []

    with get_session() as session:
        stmt = (
            select(BuyingWindowORM, CompanyORM)
            .join(CompanyORM, CompanyORM.id == BuyingWindowORM.company_id)
            .where(
                BuyingWindowORM.status.in_(("open", "closing")),
                BuyingWindowORM.confidence_score >= min_confidence,
            )
            .order_by(BuyingWindowORM.confidence_score.desc(), BuyingWindowORM.updated_at.desc())
        )
        if vertical and vertical != "all":
            stmt = stmt.where(CompanyORM.vertical == vertical)

        candidates = session.execute(stmt.limit(limit * 4)).all()

        for window, company in candidates:
            if len(dispatched_now) >= limit:
                break
            if window.id in already_sent:
                continue

            signals = list(
                session.scalars(
                    select(SignalEventORM)
                    .where(SignalEventORM.company_id == company.id)
                    .order_by(SignalEventORM.event_date.desc())
                    .limit(5)
                ).all()
            )
            trace = session.scalar(
                select(ReasoningTraceORM)
                .where(ReasoningTraceORM.buying_window_id == window.id)
                .order_by(ReasoningTraceORM.created_at.desc())
            )

            webhook_body = build_webhook_payload(company, window, signals, trace)
            slack_body = build_slack_blocks(webhook_body)
            raw_json = json.dumps(webhook_body, separators=(",", ":")).encode("utf-8")
            signature = sign_payload(raw_json, webhook_secret)

            delivery = {
                "window_id": window.id,
                "company": company.canonical_name,
                "confidence": window.confidence_score,
                "slack_status": "skipped",
                "webhook_status": "skipped",
                "signature": signature,
            }

            if dry_run:
                delivery["slack_status"] = "dry_run"
                delivery["webhook_status"] = "dry_run"
                dispatched_now.append({"delivery": delivery, "slack": slack_body, "webhook": webhook_body})
                continue

            with httpx.Client(timeout=15.0) as client:
                if slack_url:
                    resp = client.post(slack_url, json=slack_body)
                    delivery["slack_status"] = f"http_{resp.status_code}"
                if webhook_url:
                    resp = client.post(
                        webhook_url,
                        content=raw_json,
                        headers={
                            "Content-Type": "application/json",
                            "X-SignalLedger-Event": "buying_window.opened",
                            "X-SignalLedger-Timestamp": str(webhook_body["timestamp"]),
                            "X-SignalLedger-Signature": signature,
                        },
                    )
                    delivery["webhook_status"] = f"http_{resp.status_code}"

            already_sent.add(window.id)
            dispatched_now.append({"delivery": delivery})

    if not dry_run and dispatched_now:
        _save_dispatched_ids(already_sent)

    return dispatched_now


def main() -> None:
    parser = argparse.ArgumentParser(description="Dispatch buying-window alerts to Slack and signed JSON webhooks.")
    parser.add_argument("--slack-url", default=os.getenv("SLACK_WEBHOOK_URL", "").strip())
    parser.add_argument("--webhook-url", default=os.getenv("OUTBOUND_WEBHOOK_URL", "").strip())
    parser.add_argument("--webhook-secret", default=os.getenv("WEBHOOK_SIGNING_SECRET", "local-dev-secret"))
    parser.add_argument("--vertical", default="all")
    parser.add_argument("--min-confidence", type=float, default=0.80)
    parser.add_argument("--limit", type=int, default=3)
    parser.add_argument("--ignore-history", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    items = dispatch_alerts(
        slack_url=args.slack_url or None,
        webhook_url=args.webhook_url or None,
        webhook_secret=args.webhook_secret,
        vertical=args.vertical,
        min_confidence=args.min_confidence,
        limit=args.limit,
        ignore_history=args.ignore_history,
        dry_run=args.dry_run,
    )

    print(f"\n=== Phase 7 Alert Dispatcher ({'DRY RUN' if args.dry_run else 'LIVE'}) ===")
    print(f"Prepared {len(items)} buying-window alert(s):")
    for item in items:
        d = item["delivery"]
        print(
            f"  - {d['company']} ({d['confidence']:.0%}) | "
            f"slack={d['slack_status']} | webhook={d['webhook_status']} | sig={d['signature'][:22]}..."
        )
    if args.dry_run and items:
        print("\nSample Slack Block Kit Payload:\n")
        print(json.dumps(items[0]["slack"], indent=2))


if __name__ == "__main__":
    main()
