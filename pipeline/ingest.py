from __future__ import annotations

import argparse
import logging
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import func, select

# Ensure pipeline/ is on sys.path whether executed from repo root or pipeline/
PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))


def _load_dotenv_local() -> None:
    """Lightweight .env.local loader so tokens work without extra dependencies."""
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

from connectors.clinicaltrials import fetch_clinical_trials
from connectors.openfda import fetch_openfda_clearances
from connectors.tech_signals import fetch_tech_signals
from connectors.usaspending import fetch_usaspending_awards
from db import get_session, init_db, upsert_company_and_signal
from models import CompanyORM, SignalEventIn, SignalEventORM

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("ingest")

VALID_SOURCES = ("openfda", "clinicaltrials", "usaspending", "tech_signals")


@dataclass
class SourceStats:
    source: str
    fetched: int = 0
    inserted: int = 0
    duplicates_skipped: int = 0
    errors: int = 0


def _fetch_for_source(
    source: str,
    limit: int,
    days_back: int,
    min_award_usd: int,
    tech_domains: list[str],
) -> list[SignalEventIn]:
    if source == "openfda":
        return fetch_openfda_clearances(limit=limit, days_back=days_back)
    if source == "clinicaltrials":
        return fetch_clinical_trials(limit=limit, days_back=days_back)
    if source == "usaspending":
        return fetch_usaspending_awards(
            limit=limit, days_back=days_back, min_award_usd=min_award_usd
        )
    if source == "tech_signals":
        return fetch_tech_signals(limit=limit, days_back=days_back, extra_domains=tech_domains)
    raise ValueError(f"Unknown source: {source}")


def _remove_smoketest() -> None:
    with get_session() as session:
        dummy = session.scalar(
            select(CompanyORM).where(CompanyORM.domain == "smoketest-dx.example")
        )
        if dummy is not None:
            session.delete(dummy)
            logger.info("Removed Phase 1 smoke-test company (smoketest-dx.example).")


def run_ingestion(
    sources: list[str],
    limit: int,
    days_back: int,
    min_award_usd: int,
    tech_domains: list[str],
    dry_run: bool,
    clean_smoketest: bool,
) -> list[SourceStats]:
    init_db()
    if clean_smoketest and not dry_run:
        _remove_smoketest()

    results: list[SourceStats] = []

    for source in sources:
        stats = SourceStats(source=source)
        try:
            events = _fetch_for_source(
                source,
                limit=limit,
                days_back=days_back,
                min_award_usd=min_award_usd,
                tech_domains=tech_domains,
            )
            stats.fetched = len(events)
        except Exception:
            logger.exception("Connector '%s' failed completely", source)
            stats.errors += 1
            results.append(stats)
            continue

        if dry_run:
            logger.info(
                "[DRY RUN] %s fetched %d records (sample: %s)",
                source,
                len(events),
                events[0].title if events else "none",
            )
            results.append(stats)
            continue

        with get_session() as session:
            for ev in events:
                try:
                    _company, created_signal = upsert_company_and_signal(session, ev)
                    if created_signal is None:
                        stats.duplicates_skipped += 1
                    else:
                        stats.inserted += 1
                except Exception as exc:  # noqa: BLE001
                    stats.errors += 1
                    logger.warning(
                        "Failed persisting %s event (%s): %s", source, ev.company_name, exc
                    )

        results.append(stats)

    return results


def print_summary(stats_list: list[SourceStats], dry_run: bool) -> None:
    print("\n=== Ingestion Run Summary ===")
    print(f"{'Source':<16} {'Fetched':>8} {'Inserted':>10} {'Dupes':>8} {'Errors':>8}")
    print("-" * 54)
    for st in stats_list:
        print(
            f"{st.source:<16} {st.fetched:>8} {st.inserted:>10} {st.duplicates_skipped:>8} {st.errors:>8}"
        )

    if dry_run:
        return

    with get_session() as session:
        total_companies = session.scalar(select(func.count(CompanyORM.id))) or 0
        total_signals = session.scalar(select(func.count(SignalEventORM.id))) or 0
        breakdown = session.execute(
            select(
                SignalEventORM.vertical, SignalEventORM.signal_type, func.count(SignalEventORM.id)
            )
            .group_by(SignalEventORM.vertical, SignalEventORM.signal_type)
            .order_by(SignalEventORM.vertical, SignalEventORM.signal_type)
        ).all()

    print(f"\nDatabase Totals -> Companies: {total_companies} | Signal Events: {total_signals}")
    for vertical, sig_type, count in breakdown:
        print(f"  - [{vertical:<12}] {sig_type:<30}: {count}")
    print()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Ingest live public-record buying signals into local.db / Supabase."
    )
    parser.add_argument(
        "--sources",
        default="all",
        help="Comma-separated list of sources (openfda,clinicaltrials,usaspending,tech_signals) or 'all'.",
    )
    parser.add_argument(
        "--limit", type=int, default=60, help="Max records per source (default: 60)."
    )
    parser.add_argument(
        "--days-back", type=int, default=90, help="Lookback window in days (default: 90)."
    )
    parser.add_argument(
        "--min-award-usd",
        type=int,
        default=1_000_000,
        help="Min USASpending contract USD (default: 1000000).",
    )
    parser.add_argument(
        "--tech-domains",
        default="",
        help="Optional comma-separated domains to probe via DNS/TXT & Trust Center checks (e.g. stripe.com,datadoghq.com).",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="Fetch and validate records without writing to DB."
    )
    parser.add_argument(
        "--clean-smoketest",
        action="store_true",
        help="Remove Phase 1 smoketest-dx.example before seeding.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.sources.strip().lower() == "all":
        sources = list(VALID_SOURCES)
    else:
        sources = [s.strip().lower() for s in args.sources.split(",") if s.strip()]
        invalid = [s for s in sources if s not in VALID_SOURCES]
        if invalid:
            raise SystemExit(
                f"Invalid source(s): {invalid}. Choose from {VALID_SOURCES} or 'all'."
            )

    tech_domains = [d.strip() for d in args.tech_domains.split(",") if d.strip()]

    stats = run_ingestion(
        sources=sources,
        limit=args.limit,
        days_back=args.days_back,
        min_award_usd=args.min_award_usd,
        tech_domains=tech_domains,
        dry_run=args.dry_run,
        clean_smoketest=args.clean_smoketest,
    )
    print_summary(stats, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
