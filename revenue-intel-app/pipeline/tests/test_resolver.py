from __future__ import annotations

import json
import sys
from pathlib import Path

from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker

TESTS_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = TESTS_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import persist_buying_window, upsert_company_and_signal
from models import (
    Base,
    BuyingWindowORM,
    BuyingWindowSynthesis,
    CompanyAliasORM,
    CompanyORM,
    SignalEventIn,
    SignalEventORM,
)
from resolver import (
    EntityCandidate,
    EntityMatchVerdict,
    EntityResolver,
    deduplicate_database,
)

GOLDEN_PATH = TESTS_DIR / "golden_entities.json"


def _load_golden_pairs() -> list[dict]:
    data = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    assert len(data) == 50, f"Expected exactly 50 golden pairs, found {len(data)}"
    return data


def test_golden_50_offline_precision_and_recall() -> None:
    """
    Deterministic CI gate (no external API calls):
      - Precision must be >= 95% (protects against corrupting accounts with false merges)
      - Recall must be >= 90%
      - F1 must be >= 92%
    """
    pairs = _load_golden_pairs()
    resolver = EntityResolver(use_llm=False)

    tp = fp = tn = fn = 0
    failures: list[str] = []

    for row in pairs:
        cand_a = EntityCandidate.model_validate(row["a"])
        cand_b = EntityCandidate.model_validate(row["b"])
        expected = bool(row["expected_match"])
        res = resolver.resolve_pair(cand_a, cand_b)

        if expected and res.is_match:
            tp += 1
        elif not expected and res.is_match:
            fp += 1
            failures.append(
                f"FP [{row['id']} {row['category']}]: {cand_a.name} vs {cand_b.name} -> {res.tier} ({res.score})"
            )
        elif expected and not res.is_match:
            fn += 1
            if not res.needs_review:
                failures.append(
                    f"FN [{row['id']} {row['category']}]: {cand_a.name} vs {cand_b.name} -> {res.tier} ({res.score})"
                )
        else:
            tn += 1

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    print(
        f"\n[Offline Golden-50] TP={tp} FP={fp} TN={tn} FN={fn} | "
        f"Precision={precision:.2%} Recall={recall:.2%} F1={f1:.2%}"
    )

    assert fp == 0, "Zero false positives expected in offline mode:\n" + "\n".join(failures)
    assert precision >= 0.95, f"Precision {precision:.2%} below 95% gate."
    assert recall >= 0.90, f"Recall {recall:.2%} below 90% gate.\n" + "\n".join(failures)
    assert f1 >= 0.92, f"F1 {f1:.2%} below 92% gate."


def test_tier3_tiebreaker_handles_acronyms_and_short_lookalikes() -> None:
    """
    Verifies that borderline pairs in [0.76, 0.92) invoke Tier-3 Gemini judge
    and honor its structured EntityMatchVerdict.
    """
    invoked_pairs: list[tuple[str, str]] = []

    def mock_gemini_judge(
        a: EntityCandidate, b: EntityCandidate, _score: float
    ) -> EntityMatchVerdict:
        invoked_pairs.append((a.name, b.name))
        names = {a.name.lower(), b.name.lower()}
        if "gdit" in names or "ge healthcare" in names:
            return EntityMatchVerdict(
                is_same_entity=True,
                confidence=0.96,
                relationship="same_company",
                reason="Confirmed well-known corporate acronym in identical city/state.",
            )
        return EntityMatchVerdict(
            is_same_entity=False,
            confidence=0.94,
            relationship="different_company",
            reason="Distinct companies with one-character brand difference in different states.",
        )

    resolver = EntityResolver(use_llm=True, llm_judge=mock_gemini_judge)

    # Acronym positive: GDIT <-> General Dynamics Information Technology
    r1 = resolver.resolve_pair(
        EntityCandidate(name="GDIT", vertical="public_infra", hq_city="Falls Church", hq_state="VA"),
        EntityCandidate(
            name="General Dynamics Information Technology, Inc.",
            vertical="public_infra",
            hq_city="Falls Church",
            hq_state="VA",
        ),
    )
    assert r1.tier == "tier3_llm"
    assert r1.is_match is True

    # Prefix acronym positive: GE HealthCare <-> General Electric HealthCare Technologies
    r2 = resolver.resolve_pair(
        EntityCandidate(name="GE HealthCare", vertical="healthcare", hq_city="Chicago", hq_state="IL"),
        EntityCandidate(
            name="General Electric HealthCare Technologies Inc.",
            vertical="healthcare",
            hq_city="Chicago",
            hq_state="IL",
        ),
    )
    assert r2.tier == "tier3_llm"
    assert r2.is_match is True

    # Short lookalike negative: Vanta Inc. vs Manta Inc.
    r3 = resolver.resolve_pair(
        EntityCandidate(name="Vanta Inc.", vertical="tech_infra", hq_city="San Francisco", hq_state="CA"),
        EntityCandidate(name="Manta Inc.", vertical="tech_infra", hq_city="Columbus", hq_state="OH"),
    )
    assert r3.tier == "tier3_llm"
    assert r3.is_match is False
    assert len(invoked_pairs) == 3


def test_sqlite_merge_reparents_signals_windows_and_aliases() -> None:
    """
    Verifies end-to-end DB deduplication and relational integrity in an isolated
    in-memory SQLite database with PRAGMA foreign_keys = ON.
    """
    engine = create_engine("sqlite:///:memory:", future=True)

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _record) -> None:
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys = ON;")
        cur.close()

    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with SessionLocal() as session:
        c1, s1 = upsert_company_and_signal(
            session,
            SignalEventIn(
                company_name="Intuitive Surgcal Inc.",
                hq_city="Sunnyvale",
                hq_state="CA",
                vertical="healthcare",
                source_system="openfda_510k",
                signal_type="fda_510k_clearance",
                event_date="2026-10-12",
                title="FDA 510(k) Clearance K261001",
                summary="Cleared surgical robotic console accessory for hospital deployment.",
                source_url="https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=K261001",
                raw_payload={"k_number": "K261001"},
            ),
        )
        c2, s2 = upsert_company_and_signal(
            session,
            SignalEventIn(
                company_name="Intuitive Surgical, Inc.",
                domain="intuitive.com",
                hq_city="Sunnyvale",
                hq_state="CA",
                vertical="healthcare",
                source_system="clinicaltrials_v2",
                signal_type="clinical_trial_phase3",
                event_date="2026-11-05",
                title="Phase 3 Robotic Surgery Trial NCT09990001",
                summary="Expanded multi-center Phase 3 clinical trial across 40 hospitals.",
                source_url="https://clinicaltrials.gov/study/NCT09990001",
                raw_payload={"nct_id": "NCT09990001"},
            ),
        )
        assert c1.id != c2.id
        assert s1 is not None and s2 is not None

        persist_buying_window(
            session,
            c1.id,
            BuyingWindowSynthesis(
                status="open",
                window_open_date="2026-10-12",
                window_close_date="2027-04-12",
                why_now="FDA clearance opens hospital commercialization spend.",
                confidence_score=0.90,
                cited_event_ids=[s1.id],
                decision_maker_roles=["VP of Regulatory Affairs"],
                step_by_step_logic="Verified K261001 clearance date.",
            ),
            model_version="test-v1",
        )
        session.commit()

        # Run full blocked deduplicator
        resolver = EntityResolver(use_llm=False)
        report = deduplicate_database(session, resolver=resolver, dry_run=False)
        session.commit()

        assert report.merges_found == 1
        assert report.merges_applied == 1

        remaining_companies = session.scalars(select(CompanyORM)).all()
        assert len(remaining_companies) == 1
        survivor = remaining_companies[0]
        assert survivor.domain == "intuitive.com"

        signals = session.scalars(
            select(SignalEventORM).where(SignalEventORM.company_id == survivor.id)
        ).all()
        windows = session.scalars(
            select(BuyingWindowORM).where(BuyingWindowORM.company_id == survivor.id)
        ).all()
        aliases = session.scalars(
            select(CompanyAliasORM).where(CompanyAliasORM.company_id == survivor.id)
        ).all()

        assert len(signals) == 2
        assert len(windows) == 1
        assert len(aliases) >= 2
        assert any("Surgcal" in a.raw_name for a in aliases)
