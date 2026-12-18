from __future__ import annotations

import argparse
import csv
import json
import random
import sys
from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression
from sqlalchemy import delete, select

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import get_session, init_db
from models import CompanyORM, CrmDealORM, SignalEventORM
from resolver import (
    EntityCandidate,
    EntityResolver,
    company_to_candidate,
    compute_blocking_keys,
)


@dataclass
class SignalLiftMetric:
    signal_type: str
    deals_with_signal: int
    won_with_signal: int
    win_rate: float
    lift_vs_baseline: float
    avg_deal_value: float
    model_weight: float | None


@dataclass
class BacktestResult:
    total_deals: int
    matched_deals: int
    unmatched_deals: int
    baseline_win_rate: float
    signal_present_win_rate: float
    no_signal_win_rate: float
    conversion_lift: float
    historical_precision: float
    signal_recall: float
    total_won_pipeline: float
    signal_attributed_pipeline: float
    lead_window_days: list[int]
    signal_breakdown: list[SignalLiftMetric]
    matched_examples: list[dict[str, Any]]


def _parse_deal_value(raw: str | None) -> float:
    if not raw:
        return 0.0
    cleaned = str(raw).replace("$", "").replace(",", "").strip()
    try:
        return max(0.0, float(cleaned))
    except ValueError:
        return 0.0


def _normalize_outcome(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().lower()
    if val in ("won", "closed_won", "closed won", "1", "true", "win"):
        return "won"
    if val in ("lost", "closed_lost", "closed lost", "0", "false", "loss"):
        return "lost"
    return None


def _build_company_index(
    companies: list[CompanyORM],
) -> tuple[dict[str, list[CompanyORM]], dict[str, EntityCandidate]]:
    blocks: dict[str, list[CompanyORM]] = defaultdict(list)
    cand_map: dict[str, EntityCandidate] = {}
    for c in companies:
        cand = company_to_candidate(c)
        cand_map[c.id] = cand
        for key in compute_blocking_keys(cand):
            blocks[key].append(c)
            # Also add vertical-agnostic token block for CRM CSVs without vertical column
            if ":tok:" in key:
                blocks[f"any:tok:{key.split(':tok:', 1)[1]}"].append(c)
            elif ":pfx:" in key:
                blocks[f"any:pfx:{key.split(':pfx:', 1)[1]}"].append(c)
    return blocks, cand_map


def _match_crm_company(
    raw_name: str,
    resolver: EntityResolver,
    blocks: dict[str, list[CompanyORM]],
    cand_map: dict[str, EntityCandidate],
) -> CompanyORM | None:
    probe = EntityCandidate(name=raw_name, vertical="healthcare")
    probe_keys = compute_blocking_keys(probe)
    pool_map: dict[str, CompanyORM] = {}

    for k in probe_keys:
        if ":tok:" in k:
            for c in blocks.get(f"any:tok:{k.split(':tok:', 1)[1]}", []):
                pool_map[c.id] = c
        elif ":pfx:" in k:
            for c in blocks.get(f"any:pfx:{k.split(':pfx:', 1)[1]}", []):
                pool_map[c.id] = c

    best_company: CompanyORM | None = None
    best_score = 0.0
    for c in pool_map.values():
        res = resolver.resolve_pair(probe, cand_map[c.id])
        if res.is_match and res.score > best_score:
            best_company = c
            best_score = res.score
            if res.tier == "tier1_exact":
                break
    return best_company


def run_backtest(
    csv_path: Path,
    min_lead_days: int = 15,
    max_lead_days: int = 180,
    persist_deals: bool = False,
) -> BacktestResult:
    init_db()
    resolver = EntityResolver(use_llm=False)

    deals: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            name = (
                row.get("company_name") or row.get("account_name") or row.get("company") or ""
            ).strip()
            outcome = _normalize_outcome(
                row.get("outcome") or row.get("stage") or row.get("status")
            )
            close_raw = (row.get("close_date") or row.get("closed_at") or "").strip()[:10]
            if not name or outcome is None or len(close_raw) != 10:
                continue
            try:
                close_dt = date.fromisoformat(close_raw)
            except ValueError:
                continue
            deals.append(
                {
                    "company_name": name,
                    "outcome": outcome,
                    "close_date": close_dt,
                    "deal_value": _parse_deal_value(row.get("deal_value") or row.get("amount")),
                }
            )

    if not deals:
        raise ValueError(
            f"No valid CRM rows found in {csv_path}. Required columns: company_name, outcome, close_date."
        )

    with get_session() as session:
        companies = list(session.scalars(select(CompanyORM)).all())
        all_signals = list(session.scalars(select(SignalEventORM)).all())

        signals_by_company: dict[str, list[SignalEventORM]] = defaultdict(list)
        for sig in all_signals:
            signals_by_company[sig.company_id].append(sig)

        blocks, cand_map = _build_company_index(companies)

        if persist_deals:
            session.execute(delete(CrmDealORM))
            session.flush()

        evaluated: list[dict[str, Any]] = []
        all_signal_types: set[str] = set()
        matched_count = 0

        for d in deals:
            matched = _match_crm_company(d["company_name"], resolver, blocks, cand_map)
            pre_close_signals: list[SignalEventORM] = []

            if matched is not None:
                matched_count += 1
                for sig in signals_by_company.get(matched.id, []):
                    ev_dt = date.fromisoformat(sig.event_date[:10])
                    lead_days = (d["close_date"] - ev_dt).days
                    if min_lead_days <= lead_days <= max_lead_days:
                        pre_close_signals.append(sig)
                        all_signal_types.add(sig.signal_type)

            if persist_deals:
                session.add(
                    CrmDealORM(
                        company_name=d["company_name"],
                        matched_company_id=matched.id if matched else None,
                        outcome=d["outcome"],
                        close_date=d["close_date"].isoformat(),
                        deal_value=d["deal_value"],
                    )
                )

            evaluated.append(
                {
                    **d,
                    "matched_company": matched,
                    "pre_close_signals": pre_close_signals,
                    "has_signal": len(pre_close_signals) > 0,
                }
            )

    total = len(evaluated)
    total_won = sum(1 for r in evaluated if r["outcome"] == "won")
    baseline_wr = total_won / total if total else 0.0

    with_sig = [r for r in evaluated if r["has_signal"]]
    no_sig = [r for r in evaluated if not r["has_signal"]]

    won_with_sig = sum(1 for r in with_sig if r["outcome"] == "won")
    won_no_sig = sum(1 for r in no_sig if r["outcome"] == "won")

    sig_wr = won_with_sig / len(with_sig) if with_sig else 0.0
    no_sig_wr = won_no_sig / len(no_sig) if no_sig else 0.0
    lift = (sig_wr / baseline_wr) if baseline_wr > 0 else 0.0
    recall = (won_with_sig / total_won) if total_won > 0 else 0.0

    total_won_pipeline = sum(r["deal_value"] for r in evaluated if r["outcome"] == "won")
    sig_pipeline = sum(r["deal_value"] for r in with_sig if r["outcome"] == "won")

    # Fit lightweight L2 LogisticRegression across signal_type indicators for feature importance
    sorted_types = sorted(all_signal_types)
    model_weights: dict[str, float] = {}
    y = np.array([1 if r["outcome"] == "won" else 0 for r in evaluated], dtype=int)
    if sorted_types and len(evaluated) >= 10 and len(set(y.tolist())) == 2:
        X = np.zeros((len(evaluated), len(sorted_types)), dtype=float)
        for row_idx, r in enumerate(evaluated):
            present = {s.signal_type for s in r["pre_close_signals"]}
            for col_idx, st in enumerate(sorted_types):
                if st in present:
                    X[row_idx, col_idx] = 1.0
        clf = LogisticRegression(C=1.0, max_iter=500, random_state=42)
        clf.fit(X, y)
        for col_idx, st in enumerate(sorted_types):
            model_weights[st] = round(float(clf.coef_[0][col_idx]), 3)

    breakdown: list[SignalLiftMetric] = []
    for st in sorted_types:
        subset = [r for r in evaluated if any(s.signal_type == st for s in r["pre_close_signals"])]
        sub_won = sum(1 for r in subset if r["outcome"] == "won")
        sub_wr = sub_won / len(subset) if subset else 0.0
        avg_val = sum(r["deal_value"] for r in subset) / len(subset) if subset else 0.0
        breakdown.append(
            SignalLiftMetric(
                signal_type=st,
                deals_with_signal=len(subset),
                won_with_signal=sub_won,
                win_rate=round(sub_wr, 4),
                lift_vs_baseline=round(sub_wr / baseline_wr, 2) if baseline_wr > 0 else 0.0,
                avg_deal_value=round(avg_val, 2),
                model_weight=model_weights.get(st),
            )
        )
    breakdown.sort(key=lambda m: (m.lift_vs_baseline, m.deals_with_signal), reverse=True)

    examples = [
        {
            "company_name": r["company_name"],
            "matched_canonical": r["matched_company"].canonical_name,
            "outcome": r["outcome"],
            "close_date": r["close_date"].isoformat(),
            "deal_value": r["deal_value"],
            "pre_close_signals": [
                {
                    "id": s.id,
                    "signal_type": s.signal_type,
                    "event_date": s.event_date,
                    "title": s.title,
                    "lead_days": (r["close_date"] - date.fromisoformat(s.event_date[:10])).days,
                }
                for s in r["pre_close_signals"][:3]
            ],
        }
        for r in with_sig[:10]
    ]

    return BacktestResult(
        total_deals=total,
        matched_deals=matched_count,
        unmatched_deals=total - matched_count,
        baseline_win_rate=round(baseline_wr, 4),
        signal_present_win_rate=round(sig_wr, 4),
        no_signal_win_rate=round(no_sig_wr, 4),
        conversion_lift=round(lift, 2),
        historical_precision=round(sig_wr, 4),
        signal_recall=round(recall, 4),
        total_won_pipeline=round(total_won_pipeline, 2),
        signal_attributed_pipeline=round(sig_pipeline, 2),
        lead_window_days=[min_lead_days, max_lead_days],
        signal_breakdown=breakdown,
        matched_examples=examples,
    )


def generate_sample_crm_csv(output_path: Path, count: int = 60, seed: int = 42) -> Path:
    """
    Generates a synthetic Closed-Won / Closed-Lost CRM export grounded in real
    companies from the SignalLedger store (plus fictional cold-outreach accounts)
    with historical close dates bounded strictly to [2025-06-01, 2026-11-30].
    """
    init_db()
    rng = random.Random(seed)
    min_close_dt = date(2025, 6, 1)
    max_close_dt = date(2026, 11, 30)

    with get_session() as session:
        rows = session.execute(
            select(CompanyORM.canonical_name, SignalEventORM.event_date)
            .join(SignalEventORM, SignalEventORM.company_id == CompanyORM.id)
            .order_by(SignalEventORM.event_date.desc())
        ).all()

    eligible_by_company: dict[str, tuple[date, date]] = {}
    for name, ev_date in rows:
        if name in eligible_by_company:
            continue
        try:
            ev_dt = date.fromisoformat(str(ev_date)[:10])
        except ValueError:
            continue
        min_allowed = max(min_close_dt, ev_dt + timedelta(days=20))
        max_allowed = min(max_close_dt, ev_dt + timedelta(days=110))
        if min_allowed <= max_allowed:
            eligible_by_company[name] = (min_allowed, max_allowed)

    signal_companies = list(eligible_by_company.items())
    rng.shuffle(signal_companies)
    chosen_signal = signal_companies[: min(24, len(signal_companies))]

    cold_accounts = [
        "Northbridge Industrial Packaging LLC",
        "Redwood Regional Staffing Group",
        "Clearview Commercial Interiors Inc.",
        "Harborline Wholesale Foods Corp.",
        "Summit Valley Property Management",
        "Ironwood Precision Tooling Co.",
        "Oakridge Logistics & Warehousing",
        "Bluewater Marine Fabrication LLC",
        "Silverline Regional Distribution",
        "Crestview Office Equipment Supply",
        "Midwest Grain & Milling Partners",
        "Cascade Commercial Roofing Inc.",
        "Granite Peak Aggregates LLC",
        "Riverbend Printing & Signage Co.",
        "Lakeshore Commercial HVAC Services",
        "Mapleleaf Wholesale Textiles Inc.",
        "Sunbelt Packaging Solutions LLC",
        "Prairie Wind Agricultural Supply",
        "Bridgeport Mechanical Contractors",
        "Evergreen Fleet Leasing Corp.",
        "Keystone Material Handling Inc.",
        "TriCounty Waste & Recycling LLC",
        "Heartland Cold Freight Lines",
        "Bayside Marine Terminal Services",
        "Cornerstone Janitorial Systems",
        "Cedar Rapids Millwork & Cabinetry",
        "Pinecrest Paper & Corrugated Co.",
        "Valley Forge Fasteners Corp.",
        "Metroline Courier & Parcel LLC",
        "Oakmont Commercial Landscaping",
        "Starlight Apparel Distributors",
        "Westside Auto Parts Wholesale",
        "Highland Beverage Bottling Co.",
        "Crossroads Tire & Fleet Service",
        "Beacon Hill Office Furnishings",
        "Clearwater Pool & Spa Supply",
    ]

    csv_rows: list[dict[str, Any]] = []
    # 1. Accounts with real pre-close public-record signals (~72% simulated win rate)
    for idx, (comp_name, (min_allowed, max_allowed)) in enumerate(chosen_signal):
        span_days = max(0, (max_allowed - min_allowed).days)
        close_dt = min_allowed + timedelta(days=rng.randint(0, span_days))
        won = idx < int(len(chosen_signal) * 0.72)
        csv_rows.append(
            {
                "company_name": comp_name,
                "outcome": "won" if won else "lost",
                "close_date": close_dt.isoformat(),
                "deal_value": rng.choice([45000, 65000, 85000, 120000, 175000]),
            }
        )

    # 2. Synthetic cold outbound accounts with no pre-close signals (~14% baseline win rate)
    cold_needed = max(12, count - len(csv_rows))
    cold_span_days = (max_close_dt - min_close_dt).days
    for idx in range(cold_needed):
        name = cold_accounts[idx % len(cold_accounts)]
        close_dt = min_close_dt + timedelta(days=rng.randint(0, cold_span_days))
        won = idx < max(2, int(cold_needed * 0.14))
        csv_rows.append(
            {
                "company_name": name,
                "outcome": "won" if won else "lost",
                "close_date": close_dt.isoformat(),
                "deal_value": rng.choice([25000, 35000, 50000, 75000]),
            }
        )

    rng.shuffle(csv_rows)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["company_name", "outcome", "close_date", "deal_value"])
        writer.writeheader()
        writer.writerows(csv_rows)
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Backtest CRM Closed-Won/Lost deals against historical buying signals."
    )
    parser.add_argument(
        "--csv", type=Path, help="Path to CRM CSV (company_name, outcome, close_date, deal_value)."
    )
    parser.add_argument(
        "--generate-sample", type=Path, help="Generate a sample CRM CSV from data/local.db."
    )
    parser.add_argument("--min-lead-days", type=int, default=15)
    parser.add_argument("--max-lead-days", type=int, default=180)
    parser.add_argument(
        "--persist", action="store_true", help="Save matched CRM deals to crm_deals table."
    )
    parser.add_argument(
        "--json", action="store_true", help="Emit raw JSON (for Next.js /api/backtest integration)."
    )
    args = parser.parse_args()

    if args.generate_sample:
        out = generate_sample_crm_csv(args.generate_sample)
        if not args.csv:
            print(f"Generated sample CRM dataset at {out}")
            return

    if not args.csv:
        raise SystemExit("Provide --csv <path> or --generate-sample <path>.")

    result = run_backtest(
        csv_path=args.csv,
        min_lead_days=args.min_lead_days,
        max_lead_days=args.max_lead_days,
        persist_deals=args.persist,
    )

    if args.json:
        print(json.dumps(asdict(result), indent=2))
        return

    print("\n=== Quantitative CRM Backtest Report ===")
    print(f"Deals analyzed            : {result.total_deals} (matched in graph: {result.matched_deals})")
    print(f"Baseline win rate         : {result.baseline_win_rate:.1%}")
    print(f"Signal-present win rate   : {result.signal_present_win_rate:.1%} (Precision)")
    print(f"No-signal win rate        : {result.no_signal_win_rate:.1%}")
    print(f"Conversion Lift           : {result.conversion_lift:.2f}x")
    print(f"Won-deal Signal Recall    : {result.signal_recall:.1%}")
    print(
        f"Signal-Attributed Revenue : ${result.signal_attributed_pipeline:,.0f} / ${result.total_won_pipeline:,.0f}"
    )
    print("\nSignal Breakdown (Pre-Close Window):")
    print(
        f"{'Signal Type':<30} {'Deals':>6} {'Won':>5} {'WinRate':>9} {'Lift':>7} {'LogReg Wt':>10}"
    )
    print("-" * 73)
    for m in result.signal_breakdown:
        wt = f"{m.model_weight:+.3f}" if m.model_weight is not None else "n/a"
        print(
            f"{m.signal_type:<30} {m.deals_with_signal:>6} {m.won_with_signal:>5} {m.win_rate:>8.1%} {m.lift_vs_baseline:>6.2f}x {wt:>10}"
        )
    print()


if __name__ == "__main__":
    main()
