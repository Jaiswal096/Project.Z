from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from async_ingest import DEFAULT_HEALTHCARE_SOURCES, run_async_ingestion
from engine import run_engine


def main() -> None:
    """
    Daily MedTech & BioPharma Healthcare-only ingestion runner.
    Excludes tech_signals and usaspending so GitHub Actions devotes 100%
    of its compute and Postgres storage budget to scaling the Healthcare graph.
    """
    parser = argparse.ArgumentParser(description="Daily Healthcare-only SignalLedger sync.")
    parser.add_argument("--limit", type=int, default=4500)
    parser.add_argument("--days-back", type=int, default=365)
    parser.add_argument(
        "--incremental",
        action="store_true",
        help="Run fast 14-day incremental Healthcare sync (used by daily GitHub Actions cron).",
    )
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    days = min(args.days_back, 14) if args.incremental else args.days_back
    limit = min(args.limit, 1000) if args.incremental else args.limit

    summary = asyncio.run(
        run_async_ingestion(
            sources=list(DEFAULT_HEALTHCARE_SOURCES),
            limit=limit,
            days_back=days,
            dry_run=args.dry_run,
            incremental=args.incremental,
        )
    )

    print("\n=== Daily Healthcare SignalLedger Ingestion ===")
    for row in summary["sources"]:
        print(
            f"  {row['source']:<16} fetched={row['fetched']} inserted={row['inserted']} "
            f"dupes={row['duplicates_skipped']} fetch_ms={row['fetch_ms']}"
        )
    print(f"Wall Time: {summary['wall_ms']}ms | DB Commit: {summary['db_commit_ms']}ms")

    if not args.dry_run:
        eng = run_engine(mode="auto", lookback_days=365, max_companies=5000)
        print(
            f"Synthesis -> evaluated={eng.companies_evaluated} created={eng.windows_created} "
            f"unchanged={eng.skipped_unchanged} gemini={eng.gemini_synthesized} "
            f"deterministic={eng.deterministic_synthesized}"
        )


if __name__ == "__main__":
    main()
