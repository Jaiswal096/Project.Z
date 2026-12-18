from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Literal

from sqlalchemy import delete, func, select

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

from db import (
    IS_SQLITE,
    batch_upsert_buying_windows,
    get_raw_psycopg_connection,
    get_session,
    init_db,
    persist_buying_window,
)
from models import (
    BuyingWindowORM,
    BuyingWindowSynthesis,
    CompanyORM,
    ReasoningTraceORM,
    SignalEventORM,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("engine")

DEFAULT_GEMINI_MODEL = os.getenv(
    "GEMINI_ENGINE_MODEL", os.getenv("GEMINI_AUDIT_MODEL", "gemini-3.5-flash-lite")
)

FEDERAL_SIGNAL_TYPES = frozenset(
    {
        "federal_contract_award",
        "federal_contract_renewal_trap",
        "federal_contract_expiration_trap",
    }
)

# Signal severity weights, default buying-window duration (days), and target buyer personas
SIGNAL_METADATA: dict[str, dict] = {
    "fda_pma_approval": {
        "weight": 0.94,
        "duration_days": 210,
        "roles": ["VP of Quality & Regulatory", "VP of Manufacturing", "Chief Commercial Officer"],
        "angle": "FDA Premarket Approval (PMA) opens Class III commercial launch, QMS validation, sterilization, and hospital commercialization spend",
    },
    "fda_de_novo_grant": {
        "weight": 0.90,
        "duration_days": 180,
        "roles": ["VP of Quality & Regulatory", "VP of Operations", "Chief Commercial Officer"],
        "angle": "novel FDA De Novo authorization triggers immediate QMS, ERP, packaging, and commercialization spend",
    },
    "fda_510k_clearance": {
        "weight": 0.86,
        "duration_days": 180,
        "roles": ["VP of Quality & Regulatory", "VP of Manufacturing", "Supply Chain Director"],
        "angle": "FDA 510(k) clearance opens a post-clearance manufacturing, QA compliance, and launch procurement window",
    },
    "clinical_trial_phase3": {
        "weight": 0.88,
        "duration_days": 210,
        "roles": ["VP of Clinical Operations", "Head of Biometrics & Data", "Chief Medical Officer"],
        "angle": "Phase 3 clinical execution unlocks major CRO, eClinical data platform, lab, and recruitment budgets",
    },
    "clinical_trial_phase2": {
        "weight": 0.78,
        "duration_days": 180,
        "roles": [
            "VP of Clinical Operations",
            "Director of Clinical Data Management",
            "Head of R&D",
        ],
        "angle": "Phase 2 clinical progression creates active demand for trial analytics, lab services, and compliance tooling",
    },
    "federal_contract_award": {
        "weight": 0.89,
        "duration_days": 150,
        "roles": ["VP of Operations", "Director of Program Management", "Chief Financial Officer"],
        "angle": "funded prime federal award requires rapid subcontractor onboarding, compliance, equipment, and delivery software",
    },
    "trust_center_live": {
        "weight": 0.84,
        "duration_days": 120,
        "roles": ["CISO", "VP of Engineering", "Head of Security & Compliance"],
        "angle": "live enterprise Trust Center confirms active SOC 2 / enterprise sales motion and ongoing security-stack spend",
    },
    "dns_security_identity_stack": {
        "weight": 0.79,
        "duration_days": 120,
        "roles": ["CISO", "VP of IT & Security", "VP of Engineering"],
        "angle": "verified DNS security and SSO footprints show active enterprise identity and security modernization",
    },
    "github_security_compliance": {
        "weight": 0.80,
        "duration_days": 120,
        "roles": ["VP of Engineering", "Head of Security", "Platform Engineering Lead"],
        "angle": "active engineering commits in security/observability repositories indicate live vendor evaluation",
    },
    "github_iac_adoption": {
        "weight": 0.77,
        "duration_days": 120,
        "roles": ["VP of Engineering", "Head of Infrastructure", "Staff DevOps Architect"],
        "angle": "active Terraform/Kubernetes repository activity signals infrastructure scaling and cloud-ops spend",
    },
    "github_ai_agent_infra": {
        "weight": 0.82,
        "duration_days": 90,
        "roles": ["CTO", "VP of AI / ML Engineering", "Head of Platform"],
        "angle": "active MCP/LLM infrastructure commits signal production AI rollout and compute/observability demand",
    },
    "dns_cloud_infra_footprint": {
        "weight": 0.70,
        "duration_days": 90,
        "roles": ["CTO", "VP of Infrastructure", "Director of IT"],
        "angle": "cloud DNS/DMARC posture reveals active SaaS expansion or email/infrastructure hardening gaps",
    },
    "federal_contract_expiration_trap": {
        "weight": 0.93,
        "duration_days": 150,
        "roles": ["VP of Capture & Proposals", "Director of Program Management", "Chief Financial Officer"],
        "angle": "imminent federal contract expiration opens an urgent 90-180 day re-compete defense and incumbent displacement window",
    },
    "federal_contract_renewal_trap": {
        "weight": 0.88,
        "duration_days": 120,
        "roles": ["Director of Program Management", "VP of Operations", "Head of Procurement"],
        "angle": "upcoming 12/24/36-month option-year anniversary triggers vendor re-pricing, compliance audits, and stack renewal reviews",
    },
    "fda_recall_displacement": {
        "weight": 0.91,
        "duration_days": 120,
        "roles": ["VP of Quality & Regulatory", "Head of CAPA / Compliance", "Chief Commercial Officer"],
        "angle": "Class I/II FDA device recall triggers mandatory QMS/CAPA remediation spend and opens immediate competitor displacement across buyers",
    },
    "fda_cgmp_enforcement_displacement": {
        "weight": 0.89,
        "duration_days": 120,
        "roles": ["VP of Quality Assurance", "Head of Manufacturing Compliance", "Chief Regulatory Officer"],
        "angle": "FDA CGMP enforcement action drives urgent remediation consulting, QA software, and secondary supplier qualification",
    },
    "fda_warning_letter": {
        "weight": 0.95,
        "duration_days": 180,
        "roles": [
            "VP of Quality Assurance",
            "VP of Regulatory Affairs",
            "Head of QMS & Compliance",
            "Chief Operating Officer",
        ],
        "angle": "direct FDA Warning Letter enforcement triggers immediate mandatory CAPA/QMS remediation spend and executive regulatory intervention",
    },
    "fda_warning_letter_displacement": {
        "weight": 0.92,
        "duration_days": 120,
        "roles": ["VP of Regulatory Affairs", "VP of Quality & Compliance", "General Counsel"],
        "angle": "public FDA MedWatch safety/warning notice demands rapid corrective action and creates competitive replacement urgency",
    },
}

DEFAULT_META = {
    "weight": 0.72,
    "duration_days": 120,
    "roles": ["VP of Operations", "Chief Technology Officer", "Head of Procurement"],
    "angle": "recent operational public-record activity indicates an active vendor evaluation cycle",
}


def _parse_iso_date(raw: str) -> date:
    return date.fromisoformat(raw[:10])


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _compute_window_status(close_date: date, today: date) -> Literal["open", "closing", "closed"]:
    days_left = (close_date - today).days
    if days_left < 0:
        return "closed"
    if days_left <= 30:
        return "closing"
    return "open"


def _extract_federal_horizon(events: list[SignalEventORM], today: date) -> date | None:
    """
    For public_infra / USASpending contracts, inspect raw_payload for active
    performance `end_date` or upcoming `target_renewal_date` so ongoing awards
    and future renewal traps never close prematurely from an older start_date.
    """
    horizon: date | None = None
    for ev in events:
        if ev.signal_type not in FEDERAL_SIGNAL_TYPES:
            continue
        try:
            payload = json.loads(ev.raw_payload) if ev.raw_payload else {}
        except (TypeError, ValueError):
            payload = {}
        if not isinstance(payload, dict):
            continue

        renewal_raw = payload.get("target_renewal_date")
        if isinstance(renewal_raw, str) and len(renewal_raw) >= 10:
            try:
                renewal_dt = _parse_iso_date(renewal_raw)
                if renewal_dt >= today:
                    capped = min(renewal_dt, today + timedelta(days=365))
                    horizon = capped if horizon is None else max(horizon, capped)
            except ValueError:
                pass

        end_raw = payload.get("end_date")
        if isinstance(end_raw, str) and len(end_raw) >= 10:
            try:
                end_dt = _parse_iso_date(end_raw)
                if end_dt >= today:
                    # Ongoing multi-year federal contract: keep open >= 180d from event/today
                    active_close = max(
                        _parse_iso_date(ev.event_date) + timedelta(days=180),
                        min(end_dt, today + timedelta(days=180)),
                    )
                    horizon = active_close if horizon is None else max(horizon, active_close)
            except ValueError:
                pass

    return horizon


def _extract_warning_letter_boost(
    events: list[SignalEventORM],
    today: date,
) -> tuple[date | None, list[str], list[str], bool]:
    """
    For active FDA Warning Letters, compute `issue_date + 180 days`, extract top
    21 CFR citations + deficiency categories from payload metadata, and signal
    whether the 180-day remediation window is currently open.
    """
    horizon: date | None = None
    cfrs: list[str] = []
    cats: list[str] = []
    has_active_wl = False

    for ev in events:
        if ev.signal_type != "fda_warning_letter":
            continue
        try:
            payload = json.loads(ev.raw_payload) if ev.raw_payload else {}
        except (TypeError, ValueError):
            payload = {}
        if not isinstance(payload, dict):
            payload = {}

        issue_raw = payload.get("issue_date") or ev.event_date
        try:
            issue_dt = _parse_iso_date(str(issue_raw))
        except ValueError:
            issue_dt = _parse_iso_date(ev.event_date)

        wl_close = issue_dt + timedelta(days=180)
        horizon = wl_close if horizon is None else max(horizon, wl_close)
        if wl_close >= today:
            has_active_wl = True

        for c in payload.get("cfr_citations") or []:
            cs = str(c).strip()
            if cs and cs not in cfrs:
                cfrs.append(cs)
        for cat in payload.get("deficiency_categories") or []:
            cats_s = str(cat).strip()
            if cats_s and cats_s not in cats:
                cats.append(cats_s)

    return horizon, cfrs[:4], cats[:3], has_active_wl


def _synthesize_deterministic(
    company: CompanyORM,
    events: list[SignalEventORM],
    today: date,
) -> BuyingWindowSynthesis:
    """
    Citation-strict, zero-LLM temporal synthesis fallback.
    Produces calibrated confidence scores and step-by-step audit traces.
    """
    ordered = sorted(events, key=lambda e: e.event_date)
    earliest_dt = _parse_iso_date(ordered[0].event_date)
    latest_dt = _parse_iso_date(ordered[-1].event_date)

    max_weight = 0.0
    max_duration = 90
    primary_meta = DEFAULT_META
    unique_types: list[str] = []
    roles: list[str] = []

    for ev in ordered:
        meta = SIGNAL_METADATA.get(ev.signal_type, DEFAULT_META)
        if ev.signal_type not in unique_types:
            unique_types.append(ev.signal_type)
        if meta["weight"] >= max_weight:
            max_weight = meta["weight"]
            primary_meta = meta
        max_duration = max(max_duration, int(meta["duration_days"]))
        for role in meta["roles"]:
            if role not in roles:
                roles.append(role)

    # Multi-signal corroboration boost + recency decay
    distinct_bonus = min(0.12, 0.05 * (len(unique_types) - 1))
    volume_bonus = min(0.05, 0.02 * (len(ordered) - 1))
    days_since_latest = max(0, (today - latest_dt).days)
    recency_penalty = min(0.18, max(0.0, (days_since_latest - 45) * 0.0015))
    confidence = round(
        min(0.97, max(0.45, max_weight + distinct_bonus + volume_bonus - recency_penalty)), 3
    )

    non_wl_events = [e for e in ordered if e.signal_type != "fda_warning_letter"]
    non_wl_max_duration = max(
        (int(SIGNAL_METADATA.get(e.signal_type, DEFAULT_META)["duration_days"]) for e in non_wl_events),
        default=0,
    )
    non_wl_latest_dt = _parse_iso_date(non_wl_events[-1].event_date) if non_wl_events else None

    close_dt = (
        non_wl_latest_dt + timedelta(days=non_wl_max_duration)
        if non_wl_latest_dt is not None
        else latest_dt + timedelta(days=max_duration)
    )
    federal_horizon = _extract_federal_horizon(ordered, today)
    wl_horizon, wl_cfrs, wl_cats, has_active_wl = _extract_warning_letter_boost(ordered, today)
    if federal_horizon is not None:
        close_dt = max(close_dt, federal_horizon)
    elif company.vertical == "public_infra" and latest_dt >= today - timedelta(days=180):
        close_dt = max(close_dt, latest_dt + timedelta(days=180))
    if wl_horizon is not None:
        close_dt = wl_horizon if non_wl_latest_dt is None else max(close_dt, wl_horizon)

    status = "open" if has_active_wl else _compute_window_status(close_dt, today)
    if has_active_wl:
        confidence = round(max(confidence, 0.94), 3)
        wl_roles = list(SIGNAL_METADATA["fda_warning_letter"]["roles"])
        for existing_role in roles:
            if existing_role not in wl_roles:
                wl_roles.append(existing_role)
        roles = wl_roles

    latest_ev = ordered[-1]
    cfr_clause = f" [citations: {', '.join(wl_cfrs)}]" if wl_cfrs else ""
    cat_clause = f" ({', '.join(wl_cats)})" if wl_cats else ""
    if len(ordered) == 1:
        why_now = (
            f"{company.canonical_name} logged '{latest_ev.title}' on {latest_ev.event_date}; "
            f"{primary_meta['angle']}{cfr_clause}{cat_clause}."
        )
    else:
        why_now = (
            f"{company.canonical_name} chained {len(ordered)} operational records between "
            f"{ordered[0].event_date} and {latest_ev.event_date} (latest: '{latest_ev.title}'); "
            f"{primary_meta['angle']}{cfr_clause}{cat_clause}."
        )
    why_now = why_now[:595]

    trace_lines = [
        f"1. Entity: {company.canonical_name} (vertical={company.vertical}, events_in_180d={len(ordered)}).",
        "2. Chronological chain: "
        + " -> ".join(f"[{e.event_date}] {e.signal_type} ({e.id})" for e in ordered[:8])
        + ".",
        (
            f"3. Window bounds: opened {earliest_dt.isoformat()}, latest trigger {latest_dt.isoformat()}, "
            f"horizon +{max_duration}d -> closes {close_dt.isoformat()} (status={status})."
        ),
        (
            f"4. Confidence math: base_weight={max_weight:.2f} + distinct_bonus={distinct_bonus:.2f} "
            f"+ volume_bonus={volume_bonus:.2f} - recency_decay={recency_penalty:.3f} = {confidence:.3f}."
        ),
    ]

    return BuyingWindowSynthesis(
        status=status,
        window_open_date=earliest_dt.isoformat(),
        window_close_date=close_dt.isoformat(),
        why_now=why_now,
        confidence_score=confidence,
        cited_event_ids=[e.id for e in ordered],
        decision_maker_roles=roles[:4],
        step_by_step_logic="\n".join(trace_lines),
    )


def _synthesize_with_gemini(
    client,
    model_name: str,
    company: CompanyORM,
    events: list[SignalEventORM],
    today: date,
) -> tuple[BuyingWindowSynthesis, int]:
    from google.genai import types

    ordered = sorted(events, key=lambda e: e.event_date)
    valid_ids = {e.id for e in ordered}
    events_payload = [
        {
            "event_id": e.id,
            "event_date": e.event_date,
            "signal_type": e.signal_type,
            "title": e.title,
            "summary": e.summary,
            "source_url": e.source_url,
        }
        for e in ordered
    ]

    prompt = (
        f"Today's date is {today.isoformat()}.\n"
        "You are a senior B2B revenue intelligence analyst synthesizing verified operational public records "
        "into a concise, high-precision Buying Window.\n"
        "STRICT RULES:\n"
        "1. NEVER invent dates, dollar amounts, filings, or IDs not present in the input records.\n"
        "2. `cited_event_ids` MUST contain ONLY exact `event_id` strings from the input list.\n"
        "3. `window_open_date` should be the earliest relevant trigger date; `window_close_date` should be "
        "90-210 days after the latest trigger depending on capex/regulatory cycle.\n"
        "4. `status` must be 'closed' if window_close_date < today, 'closing' if <= 30 days left, else 'open'.\n"
        "5. `why_now` must be crisp, concrete, and cite the exact operational change (max 400 chars).\n"
        "6. `step_by_step_logic` must explain how each cited event_id connects chronologically into budget urgency.\n\n"
        f"Company: {company.canonical_name} | Vertical: {company.vertical} | "
        f"Domain: {company.domain or 'unknown'} | HQ: {company.hq_city or ''}, {company.hq_state or ''}\n"
        f"Verified Signal Events JSON:\n{json.dumps(events_payload, indent=2)}\n"
    )

    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.1,
            response_mime_type="application/json",
            response_schema=BuyingWindowSynthesis,
        ),
    )

    if getattr(response, "parsed", None) is not None:
        parsed = response.parsed
        synthesis = (
            parsed
            if isinstance(parsed, BuyingWindowSynthesis)
            else BuyingWindowSynthesis.model_validate(parsed)
        )
    elif response.text:
        synthesis = BuyingWindowSynthesis.model_validate_json(_strip_json_fences(response.text))
    else:
        raise RuntimeError("Empty Gemini response.")

    # Enforce strict citation subset before returning
    cleaned_ids = [eid for eid in synthesis.cited_event_ids if eid in valid_ids]
    if not cleaned_ids:
        raise ValueError("Gemini returned zero valid cited_event_ids.")
    synthesis.cited_event_ids = cleaned_ids

    usage = getattr(response, "usage_metadata", None)
    token_count = int(getattr(usage, "total_token_count", 0) or 0)
    return synthesis, token_count


@dataclass
class EngineStats:
    companies_evaluated: int = 0
    windows_created: int = 0
    skipped_unchanged: int = 0
    gemini_synthesized: int = 0
    deterministic_synthesized: int = 0
    errors: int = 0


def run_engine(
    mode: Literal["auto", "gemini", "deterministic"] = "auto",
    lookback_days: int = 365,
    max_companies: int = 5000,
    force: bool = False,
    model_name: str = DEFAULT_GEMINI_MODEL,
    max_gemini_windows: int = 25,
) -> EngineStats:
    init_db()
    today = date.today()
    cutoff_iso = (today - timedelta(days=lookback_days)).isoformat()

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    has_gemini = bool(api_key and api_key != "REPLACE_WITH_YOUR_KEY")
    if mode == "gemini" and not has_gemini:
        raise SystemExit(
            "GEMINI_API_KEY is missing in .env.local. Use --mode auto or --mode deterministic."
        )

    genai_client = None
    if mode in ("auto", "gemini") and has_gemini:
        from google import genai

        genai_client = genai.Client(api_key=api_key)
        logger.info("Engine running with Gemini structured synthesis (%s).", model_name)
    else:
        logger.info("Engine running in deterministic citation-verified mode.")

    stats = EngineStats()

    if not IS_SQLITE:
        return _run_engine_batched_postgres(
            mode=mode,
            today=today,
            cutoff_iso=cutoff_iso,
            max_companies=max_companies,
            force=force,
            genai_client=genai_client,
            model_name=model_name,
            max_gemini_windows=max_gemini_windows,
            stats=stats,
        )

    with get_session() as session:
        # Prioritize accounts with multiple recent signals first, then highest recency
        company_rows = session.execute(
            select(
                CompanyORM.id,
                func.count(SignalEventORM.id).label("sig_count"),
                func.max(SignalEventORM.event_date).label("latest_date"),
            )
            .join(SignalEventORM, SignalEventORM.company_id == CompanyORM.id)
            .where(SignalEventORM.event_date >= cutoff_iso)
            .group_by(CompanyORM.id)
            .order_by(
                func.count(SignalEventORM.id).desc(), func.max(SignalEventORM.event_date).desc()
            )
            .limit(max_companies)
        ).all()

        evaluated_ids = {row[0] for row in company_rows}
        # Also include public_infra contractors whose award start_date predates cutoff_iso
        # when their contract end_date or target_renewal_date remains active in the future.
        extra_public_ids = list(
            session.scalars(
                select(CompanyORM.id).where(
                    CompanyORM.vertical == "public_infra",
                    CompanyORM.id.notin_(evaluated_ids) if evaluated_ids else True,
                )
            ).all()
        )
        all_target_ids = [row[0] for row in company_rows] + extra_public_ids

        for company_id in all_target_ids:
            stats.companies_evaluated += 1
            company = session.get(CompanyORM, company_id)
            if company is None:
                continue

            events = list(
                session.scalars(
                    select(SignalEventORM)
                    .where(
                        SignalEventORM.company_id == company_id,
                        SignalEventORM.event_date >= cutoff_iso,
                    )
                    .order_by(SignalEventORM.event_date.asc())
                ).all()
            )
            if not events and company.vertical == "public_infra":
                candidate_events = list(
                    session.scalars(
                        select(SignalEventORM)
                        .where(SignalEventORM.company_id == company_id)
                        .order_by(SignalEventORM.event_date.asc())
                    ).all()
                )
                if _extract_federal_horizon(candidate_events, today) is not None:
                    events = candidate_events[-5:]
            if not events:
                continue

            event_id_set = {e.id for e in events}
            existing_windows = list(
                session.scalars(
                    select(BuyingWindowORM).where(BuyingWindowORM.company_id == company_id)
                ).all()
            )

            if existing_windows and not force:
                already_covered = False
                for w in existing_windows:
                    try:
                        cited = set(json.loads(w.cited_event_ids))
                        if event_id_set.issubset(cited):
                            already_covered = True
                            break
                    except json.JSONDecodeError:
                        continue
                if already_covered:
                    stats.skipped_unchanged += 1
                    continue

            if existing_windows:
                session.execute(
                    delete(BuyingWindowORM).where(BuyingWindowORM.company_id == company_id)
                )
                session.flush()

            try:
                use_llm_now = (
                    genai_client is not None
                    and (mode == "gemini" or stats.gemini_synthesized < max_gemini_windows)
                )
                if use_llm_now:
                    try:
                        synthesis, tokens = _synthesize_with_gemini(
                            genai_client, model_name, company, events, today
                        )
                        used_model = model_name
                        stats.gemini_synthesized += 1
                    except Exception as exc:
                        if mode == "gemini":
                            raise
                        logger.warning(
                            "Gemini fallback -> deterministic for %s: %s",
                            company.canonical_name,
                            exc,
                        )
                        synthesis = _synthesize_deterministic(company, events, today)
                        used_model = "deterministic-v1"
                        tokens = 0
                        stats.deterministic_synthesized += 1
                else:
                    synthesis = _synthesize_deterministic(company, events, today)
                    used_model = "deterministic-v1"
                    tokens = 0
                    stats.deterministic_synthesized += 1

                persist_buying_window(
                    session,
                    company_id=company.id,
                    synthesis=synthesis,
                    model_version=used_model,
                    token_count=tokens,
                )
                stats.windows_created += 1
            except Exception as exc:  # noqa: BLE001
                stats.errors += 1
                logger.error("Failed synthesizing window for %s: %s", company.canonical_name, exc)

    return stats


def _run_engine_batched_postgres(
    *,
    mode: str,
    today: date,
    cutoff_iso: str,
    max_companies: int,
    force: bool,
    genai_client: Any,
    model_name: str,
    max_gemini_windows: int,
    stats: EngineStats,
) -> EngineStats:
    """
    Bulk-loads companies, signals, and existing windows in 3 queries, synthesizes
    citation-verified BuyingWindows in memory without OOM or N+1 round-trips, and
    flushes via psycopg batched executemany (chunks of 500) with ON CONFLICT DO UPDATE.
    """
    with get_raw_psycopg_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.id, c.canonical_name, c.normalized_name, c.domain, c.vertical,
                       c.hq_city, c.hq_state, c.uei_or_ein
                FROM public.companies c
                JOIN (
                  SELECT company_id, COUNT(*) AS sig_count, MAX(event_date) AS latest_date
                  FROM public.signal_events
                  WHERE event_date >= %s
                  GROUP BY company_id
                  ORDER BY COUNT(*) DESC, MAX(event_date) DESC
                  LIMIT %s
                ) recent ON recent.company_id = c.id
                """,
                (cutoff_iso, max_companies),
            )
            comp_rows = cur.fetchall()
            target_cids = [str(r[0]) for r in comp_rows]
            if not target_cids:
                return stats

            cur.execute(
                """
                SELECT id, company_id, vertical, signal_type, event_date, title, summary, source_url, raw_payload
                FROM public.signal_events
                WHERE company_id = ANY(%s) AND event_date >= %s
                ORDER BY event_date ASC
                """,
                (target_cids, cutoff_iso),
            )
            sig_rows = cur.fetchall()

            cur.execute(
                """
                SELECT id, company_id, cited_event_ids
                FROM public.buying_windows
                WHERE company_id = ANY(%s)
                ORDER BY updated_at DESC
                """,
                (target_cids,),
            )
            win_rows = cur.fetchall()

    signals_by_cid: dict[str, list[SignalEventORM]] = {}
    for sid, cid, vert, stype, edate, title, summary, url, payload in sig_rows:
        signals_by_cid.setdefault(str(cid), []).append(
            SignalEventORM(
                id=str(sid),
                company_id=str(cid),
                vertical=str(vert),
                signal_type=str(stype),
                event_date=str(edate),
                title=str(title),
                summary=str(summary),
                source_url=str(url),
                raw_payload=str(payload or "{}"),
                raw_payload_hash="",
            )
        )

    existing_win_by_cid: dict[str, tuple[str, set[str]]] = {}
    for wid, cid, cited_raw in win_rows:
        cid_s = str(cid)
        if cid_s in existing_win_by_cid:
            continue
        try:
            cited_set = {str(x) for x in json.loads(str(cited_raw or "[]"))}
        except (TypeError, ValueError):
            cited_set = set()
        existing_win_by_cid[cid_s] = (str(wid), cited_set)

    pending_records: list[dict[str, Any]] = []
    for cid, cname, nname, dom, vert, city, state, uei in comp_rows:
        cid_s = str(cid)
        stats.companies_evaluated += 1
        events = signals_by_cid.get(cid_s, [])
        if not events:
            continue

        event_id_set = {e.id for e in events}
        existing_entry = existing_win_by_cid.get(cid_s)
        if existing_entry and not force and event_id_set.issubset(existing_entry[1]):
            stats.skipped_unchanged += 1
            continue

        company = CompanyORM(
            id=cid_s,
            canonical_name=str(cname),
            normalized_name=str(nname),
            domain=dom,
            vertical=str(vert),
            hq_city=city,
            hq_state=state,
            uei_or_ein=uei,
        )

        try:
            use_llm_now = genai_client is not None and (
                mode == "gemini" or stats.gemini_synthesized < max_gemini_windows
            )
            if use_llm_now:
                try:
                    synthesis, tokens = _synthesize_with_gemini(
                        genai_client, model_name, company, events, today
                    )
                    used_model = model_name
                    stats.gemini_synthesized += 1
                except Exception as exc:
                    if mode == "gemini":
                        raise
                    logger.warning(
                        "Gemini fallback -> deterministic for %s: %s",
                        company.canonical_name,
                        exc,
                    )
                    synthesis = _synthesize_deterministic(company, events, today)
                    used_model = "deterministic-v1"
                    tokens = 0
                    stats.deterministic_synthesized += 1
            else:
                synthesis = _synthesize_deterministic(company, events, today)
                used_model = "deterministic-v1"
                tokens = 0
                stats.deterministic_synthesized += 1

            missing = set(synthesis.cited_event_ids) - event_id_set
            if missing:
                raise ValueError(f"Invalid cited_event_ids: {sorted(missing)}")

            win_id = existing_entry[0] if existing_entry else f"win_{cid_s.removeprefix('cmp_')}"
            trace_id = f"trc_{win_id.removeprefix('win_')}"
            pending_records.append(
                {
                    "window_id": win_id,
                    "trace_id": trace_id,
                    "company_id": cid_s,
                    "synthesis": synthesis,
                    "model_version": used_model,
                    "token_count": tokens,
                }
            )
        except Exception as exc:  # noqa: BLE001
            stats.errors += 1
            logger.error("Failed synthesizing window for %s: %s", company.canonical_name, exc)

    if pending_records:
        stats.windows_created = batch_upsert_buying_windows(pending_records, chunk_size=500)

    return stats


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Synthesize cited Buying Windows & Reasoning Traces."
    )
    parser.add_argument("--mode", choices=("auto", "gemini", "deterministic"), default="auto")
    parser.add_argument("--lookback-days", type=int, default=365)
    parser.add_argument("--max-companies", type=int, default=5000)
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-synthesize windows even if signals are unchanged.",
    )
    args = parser.parse_args()

    stats = run_engine(
        mode=args.mode,
        lookback_days=args.lookback_days,
        max_companies=args.max_companies,
        force=args.force,
    )

    with get_session() as session:
        total_windows = session.scalar(select(func.count(BuyingWindowORM.id))) or 0
        total_traces = session.scalar(select(func.count(ReasoningTraceORM.id))) or 0

    print("\n=== Phase 4 Buying-Window Engine Summary ===")
    print(f"Companies evaluated       : {stats.companies_evaluated}")
    print(f"Windows created           : {stats.windows_created}")
    print(f"Skipped (unchanged)       : {stats.skipped_unchanged}")
    print(
        f"Gemini / Deterministic    : {stats.gemini_synthesized} / {stats.deterministic_synthesized}"
    )
    print(f"Errors                    : {stats.errors}")
    print(f"DB Totals -> Windows: {total_windows} | Reasoning Traces: {total_traces}\n")


if __name__ == "__main__":
    main()
