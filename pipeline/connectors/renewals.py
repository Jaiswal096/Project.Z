from __future__ import annotations

import asyncio
import calendar
import logging
import os
import re
import xml.etree.ElementTree as ET
from datetime import date, timedelta
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import quote

import httpx
from models import SignalEventIn

logger = logging.getLogger("renewals")

USASPENDING_URL = "https://api.usaspending.gov/api/v2/search/spending_by_award/"
OPENFDA_DEVICE_ENF_URL = "https://api.fda.gov/device/enforcement.json"
OPENFDA_DRUG_ENF_URL = "https://api.fda.gov/drug/enforcement.json"
FDA_MEDWATCH_RSS_URL = (
    "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/medwatch/rss.xml"
)

DEFAULT_HEADERS = {
    "User-Agent": "RevenueIntelEngine/0.1 (public-record-pipeline)",
}

IGNORED_RECIPIENTS = {
    "MULTIPLE RECIPIENTS",
    "MISCELLANEOUS FOREIGN AWARDEES",
    "REDACTED DUE TO PII",
    "UNKNOWN",
}

USASPENDING_FIELDS = [
    "Award ID",
    "Recipient Name",
    "Recipient UEI",
    "Award Amount",
    "Start Date",
    "End Date",
    "Awarding Agency",
    "Awarding Sub Agency",
    "Description",
    "Place of Performance State Code",
    "NAICS Code",
]


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(str(text or "").split()).strip()
    return cleaned if len(cleaned) <= max_len else f"{cleaned[: max_len - 3].rstrip()}..."


def _normalize_date(raw: str | None) -> str | None:
    if not raw:
        return None
    s = raw.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}.*", s):
        return s[:10]
    if re.fullmatch(r"\d{8}", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    return None


def _add_months(dt: date, months: int) -> date:
    """Leap-year-safe calendar month offset (handles Feb 29 cleanly)."""
    total_months = (dt.year * 12 + (dt.month - 1)) + months
    year = total_months // 12
    month = (total_months % 12) + 1
    day = min(dt.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _format_usd(amount: float) -> str:
    if amount >= 1_000_000_000:
        return f"${amount / 1_000_000_000:.2f}B"
    if amount >= 1_000_000:
        return f"${amount / 1_000_000:.2f}M"
    return f"${amount:,.0f}"


async def _request_with_retry(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    retries: int = 3,
) -> httpx.Response | None:
    for attempt in range(retries):
        try:
            resp = await client.request(method, url, params=params, json=json_body)
            if resp.status_code == 404:
                return resp
            if resp.status_code in (429, 500, 502, 503, 504):
                wait_s = 1.5 * (2**attempt)
                logger.warning("%s %s -> HTTP %s; retrying in %.1fs...", method, url, resp.status_code, wait_s)
                await asyncio.sleep(wait_s)
                continue
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == retries - 1:
                logger.warning("%s %s failed after %d attempts: %s", method, url, retries, exc)
                return None
            await asyncio.sleep(1.5 * (2**attempt))
    return None


# ---------------------------------------------------------------------------
# Stream 1: Federal Contract 12 / 24 / 36-Month Renewal & Expiration Traps
# ---------------------------------------------------------------------------

def _classify_contract_trap(
    start_dt: date,
    end_dt: date | None,
    today: date,
    renewal_horizon_days: int = 120,
    expiration_horizon_days: int = 180,
) -> dict[str, Any] | None:
    """
    Determines whether a live prime contract is entering:
      1. An imminent End-Date re-compete / expiration trap (15..180 days away), OR
      2. A 12 / 24 / 36-month option-year anniversary renewal trap (0..120 days away)
         while the contract period of performance is still active.
    """
    if end_dt is not None and end_dt < today:
        return None  # Already expired

    # Priority 1: Imminent contract expiration / re-compete RFP trap
    if end_dt is not None:
        days_to_end = (end_dt - today).days
        if 15 <= days_to_end <= expiration_horizon_days:
            # Stable calendar trigger date (180d prior to expiration, clamped to <= today)
            trigger_dt = min(today, end_dt - timedelta(days=expiration_horizon_days))
            months_elapsed = max(12, round((end_dt - start_dt).days / 30.4375))
            return {
                "signal_type": "federal_contract_expiration_trap",
                "trap_kind": "expiration_recompete",
                "cycle_months": months_elapsed,
                "target_date": end_dt,
                "trigger_date": trigger_dt,
                "days_until_target": days_to_end,
            }

    # Priority 2: Upcoming 12, 24, or 36-month option-year anniversary trap
    for months in (12, 24, 36):
        anniv_dt = _add_months(start_dt, months)
        days_to_anniv = (anniv_dt - today).days
        if 0 <= days_to_anniv <= renewal_horizon_days:
            # Skip if contract terminates before this anniversary
            if end_dt is not None and end_dt < anniv_dt:
                continue
            trigger_dt = min(today, anniv_dt - timedelta(days=renewal_horizon_days))
            return {
                "signal_type": "federal_contract_renewal_trap",
                "trap_kind": f"option_year_{months}m",
                "cycle_months": months,
                "target_date": anniv_dt,
                "trigger_date": trigger_dt,
                "days_until_target": days_to_anniv,
            }

    return None


async def _fetch_usaspending_cohort(
    client: httpx.AsyncClient,
    cohort_months: int,
    today: date,
    per_cohort_limit: int,
    min_award_usd: int,
    renewal_horizon_days: int,
) -> list[SignalEventIn]:
    # Cohort window: contracts that started (cohort_months) ago + [0..renewal_horizon_days]
    # so their 12/24/36-month anniversary lands within [today, today + renewal_horizon_days].
    anchor_start = _add_months(today, -cohort_months)
    anchor_end = _add_months(today + timedelta(days=renewal_horizon_days), -cohort_months)

    body = {
        "fields": USASPENDING_FIELDS,
        "filters": {
            "award_type_codes": ["A", "B", "C", "D"],
            "time_period": [
                {
                    "start_date": anchor_start.isoformat(),
                    "end_date": anchor_end.isoformat(),
                    "date_type": "new_awards_only",
                }
            ],
            "award_amounts": [{"lower_bound": int(min_award_usd)}],
        },
        "sort": "Award Amount",
        "order": "desc",
        "limit": min(100, max(25, per_cohort_limit * 3)),
        "page": 1,
    }

    resp = await _request_with_retry(client, "POST", USASPENDING_URL, json_body=body)
    if resp is None or resp.status_code == 404:
        return []

    rows = resp.json().get("results") or []
    events: list[SignalEventIn] = []

    for row in rows:
        recipient = " ".join(str(row.get("Recipient Name") or "").split()).strip()
        internal_id = str(row.get("generated_internal_id") or "").strip()
        if len(recipient) < 2 or recipient.upper() in IGNORED_RECIPIENTS or not internal_id:
            continue

        start_iso = _normalize_date(row.get("Start Date"))
        if not start_iso:
            continue
        start_dt = date.fromisoformat(start_iso)
        end_iso = _normalize_date(row.get("End Date"))
        end_dt = date.fromisoformat(end_iso) if end_iso else None

        try:
            amount = float(row.get("Award Amount") or 0)
        except (TypeError, ValueError):
            continue
        if amount < min_award_usd:
            continue

        trap = _classify_contract_trap(
            start_dt=start_dt,
            end_dt=end_dt,
            today=today,
            renewal_horizon_days=renewal_horizon_days,
        )
        if trap is None:
            continue

        award_id = str(row.get("Award ID") or internal_id).strip()
        agency = " ".join(str(row.get("Awarding Agency") or "U.S. Federal Agency").split()).strip()
        desc = " ".join(str(row.get("Description") or "").split()).strip()
        uei = str(row.get("Recipient UEI") or "").strip() or None
        state = str(row.get("Place of Performance State Code") or "").strip() or None
        naics = str(row.get("NAICS Code") or "").strip() or None
        usd_label = _format_usd(amount)

        target_iso = trap["target_date"].isoformat()
        if trap["trap_kind"] == "expiration_recompete":
            title = _truncate(
                f"Re-Compete Expiration Trap ({usd_label}, Ends {target_iso}): {agency} — {award_id}",
                240,
            )
            urgency_note = (
                f"Incumbent {recipient}'s {usd_label} federal contract ({award_id}, {agency}) expires on {target_iso} "
                f"(started {start_iso}). Contracting officers finalize renewal and re-compete vendor shortlists "
                "90–180 days prior to expiration—creating an immediate renewal-defense or displacement window."
            )
        else:
            months = trap["cycle_months"]
            title = _truncate(
                f"{months}-Month Contract Renewal Trap ({usd_label}, Option {target_iso}): {agency}",
                240,
            )
            urgency_note = (
                f"{recipient} hits the {months}-month option-year anniversary on {target_iso} for its {usd_label} "
                f"prime contract ({award_id}, {agency}; active through {end_iso or 'ongoing'}). "
                "Option-year reviews trigger subcontractor re-pricing, software stack renewals, and incumbent audits."
            )

        summary_parts = [
            urgency_note,
            f"Scope: {_truncate(desc, 180)}." if desc else "",
            f"NAICS: {naics}." if naics else "",
        ]
        summary = " ".join(p for p in summary_parts if p)

        # Deterministic payload (excludes `today` / `days_until_target`) for 100% idempotent hashing
        stable_payload = {
            "generated_internal_id": internal_id,
            "award_id": award_id,
            "recipient_name": recipient,
            "recipient_uei": uei,
            "award_amount": amount,
            "start_date": start_iso,
            "end_date": end_iso,
            "trap_kind": trap["trap_kind"],
            "cycle_months": trap["cycle_months"],
            "target_renewal_date": target_iso,
            "awarding_agency": agency,
            "naics_code": naics,
        }

        events.append(
            SignalEventIn(
                company_name=recipient,
                hq_state=state,
                uei_or_ein=uei,
                vertical="public_infra",
                source_system="usaspending_renewal_traps",
                signal_type=trap["signal_type"],
                event_date=trap["trigger_date"].isoformat(),
                title=title,
                summary=summary,
                source_url=f"https://www.usaspending.gov/award/{internal_id}",
                raw_payload=stable_payload,
            )
        )
        if len(events) >= per_cohort_limit:
            break

    return events


async def fetch_contract_renewal_traps_async(
    client: httpx.AsyncClient,
    limit: int = 36,
    min_award_usd: int = 1_000_000,
    renewal_horizon_days: int = 120,
) -> list[SignalEventIn]:
    today = date.today()
    per_cohort = max(4, (limit + 2) // 3)

    batches = await asyncio.gather(
        _fetch_usaspending_cohort(client, 12, today, per_cohort, min_award_usd, renewal_horizon_days),
        _fetch_usaspending_cohort(client, 24, today, per_cohort, min_award_usd, renewal_horizon_days),
        _fetch_usaspending_cohort(client, 36, today, per_cohort, min_award_usd, renewal_horizon_days),
        return_exceptions=True,
    )

    events: list[SignalEventIn] = []
    seen_ids: set[str] = set()
    for batch in batches:
        if isinstance(batch, Exception):
            logger.warning("USASpending renewal cohort failed: %s", batch)
            continue
        for ev in batch:
            key = f"{ev.raw_payload.get('generated_internal_id')}:{ev.raw_payload.get('trap_kind')}"
            if key in seen_ids:
                continue
            seen_ids.add(key)
            events.append(ev)
            if len(events) >= limit:
                return events

    return events


# ---------------------------------------------------------------------------
# Stream 2: FDA Class I/II Recalls, CGMP Enforcement & MedWatch Alerts
# ---------------------------------------------------------------------------

async def _fetch_openfda_enforcement(
    client: httpx.AsyncClient,
    endpoint_url: str,
    source_system: str,
    signal_type: str,
    domain_label: str,
    limit: int,
    days_back: int,
) -> list[SignalEventIn]:
    end_dt = date.today()
    start_dt = end_dt - timedelta(days=max(60, days_back))
    # Focus on high-urgency Class I & Class II recalls (serious safety or CGMP/quality failure)
    search_expr = (
        f'report_date:[{start_dt:%Y%m%d} TO {end_dt:%Y%m%d}] '
        f'AND (classification:"Class I" OR classification:"Class II")'
    )

    params: dict[str, Any] = {
        "search": search_expr,
        "sort": "report_date:desc",
        "limit": min(100, max(10, limit * 2)),
    }
    api_key = os.getenv("OPENFDA_API_KEY", "").strip()
    if api_key and api_key != "REPLACE_WITH_YOUR_KEY":
        params["api_key"] = api_key

    resp = await _request_with_retry(client, "GET", endpoint_url, params=params)
    if resp is None or resp.status_code == 404:
        return []

    rows = resp.json().get("results") or []
    events: list[SignalEventIn] = []
    seen_firm_event: set[str] = set()

    for row in rows:
        firm = " ".join(str(row.get("recalling_firm") or "").split()).strip()
        recall_num = str(row.get("recall_number") or "").strip()
        if len(firm) < 2 or not recall_num or recall_num.upper() == "N/A":
            continue

        # Collapse multi-lot recalls sharing the same FDA event_id for the same firm
        event_id = str(row.get("event_id") or recall_num).strip()
        dedupe_key = f"{firm.lower()}:{event_id}"
        if dedupe_key in seen_firm_event:
            continue
        seen_firm_event.add(dedupe_key)

        report_date = _normalize_date(row.get("report_date")) or _normalize_date(
            row.get("recall_initiation_date")
        )
        if not report_date:
            continue

        classification = str(row.get("classification") or "Class II").strip()
        status = str(row.get("status") or "Ongoing").strip()
        reason = _truncate(row.get("reason_for_recall") or "Quality or regulatory deviation", 220)
        product = _truncate(row.get("product_description") or domain_label, 140)
        city = " ".join(str(row.get("city") or "").split()).strip() or None
        state = " ".join(str(row.get("state") or "").split()).strip() or None
        voluntary = str(row.get("voluntary_mandated") or "").strip()

        title = _truncate(
            f"FDA {classification} {domain_label} Recall ({recall_num}): {firm}",
            240,
        )
        summary_parts = [
            f"{firm} logged an FDA {classification} {domain_label.lower()} enforcement recall ({recall_num}, status: {status}) reported {report_date}.",
            f"Product: {product}.",
            f"Root cause / reason: {reason}.",
            f"Action: {voluntary}." if voluntary else "",
            "High-severity recalls trigger immediate QMS/CAPA remediation spend at the recalling firm and open competitor displacement windows across affected hospital/buyer accounts.",
        ]
        summary = " ".join(p for p in summary_parts if p)

        encoded_num = quote(f'"{recall_num}"', safe="")
        source_url = f"{endpoint_url}?search=recall_number:{encoded_num}"

        stable_payload = {
            "recall_number": recall_num,
            "event_id": event_id,
            "recalling_firm": firm,
            "classification": classification,
            "status": status,
            "report_date": report_date,
            "recall_initiation_date": _normalize_date(row.get("recall_initiation_date")),
            "reason_for_recall": reason,
            "product_description": product,
            "city": city,
            "state": state,
        }

        events.append(
            SignalEventIn(
                company_name=firm,
                hq_city=city,
                hq_state=state,
                vertical="healthcare",
                source_system=source_system,
                signal_type=signal_type,
                event_date=report_date,
                title=title,
                summary=summary,
                source_url=source_url,
                raw_payload=stable_payload,
            )
        )
        if len(events) >= limit:
            break

    return events


async def _fetch_fda_medwatch_alerts(
    client: httpx.AsyncClient,
    limit: int = 10,
) -> list[SignalEventIn]:
    """
    Best-effort parser for FDA's official MedWatch Safety & Warning XML RSS feed.
    Degrades gracefully (returns []) if FDA WAF throttles or XML schema shifts.
    """
    resp = await _request_with_retry(client, "GET", FDA_MEDWATCH_RSS_URL, retries=2)
    if resp is None or resp.status_code != 200:
        return []

    try:
        root = ET.fromstring(resp.text)
    except ET.ParseError:
        return []

    events: list[SignalEventIn] = []
    for item in root.findall(".//item"):
        title_raw = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        desc = (item.findtext("description") or "").strip()
        pub_raw = (item.findtext("pubDate") or "").strip()

        if not title_raw or not link.startswith("https://"):
            continue

        # Only keep alerts naming a firm or recall/warning/safety action
        if not re.search(
            r"\b(recall|warning|alert|safety|firm|issues|removes)\b",
            f"{title_raw} {desc}",
            re.IGNORECASE,
        ):
            continue

        try:
            pub_iso = parsedate_to_datetime(pub_raw).date().isoformat()
        except (IndexError, TypeError, ValueError):
            pub_iso = date.today().isoformat()

        # Heuristic firm extraction from standard MedWatch title ("<Firm> Issues Voluntary Recall...")
        firm_match = re.match(
            r"^([A-Z][A-Za-z0-9&.,'\-\s]{2,55}?)(?:\s+(?:Issues|Recalls|Expands|Announces|Voluntarily|Alert|Warning)\b|:)",
            title_raw,
        )
        if not firm_match:
            continue
        firm = firm_match.group(1).strip(" -:,")
        if len(firm) < 3 or firm.lower().startswith(("fda ", "u.s. food", "medwatch")):
            continue

        clean_desc = _truncate(re.sub(r"<[^>]+>", " ", desc), 280)
        events.append(
            SignalEventIn(
                company_name=firm,
                vertical="healthcare",
                source_system="fda_medwatch_rss",
                signal_type="fda_warning_letter_displacement",
                event_date=pub_iso,
                title=_truncate(f"FDA MedWatch Safety / Warning Alert: {title_raw}", 240),
                summary=(
                    f"Official FDA MedWatch safety/warning notice involving {firm} published {pub_iso}. "
                    f"{clean_desc or title_raw}. "
                    "Public FDA safety warnings create urgent compliance remediation budgets and competitor displacement openings."
                ),
                source_url=link,
                raw_payload={
                    "firm": firm,
                    "title": title_raw,
                    "pub_date": pub_iso,
                    "link": link,
                },
            )
        )
        if len(events) >= limit:
            break

    return events


async def fetch_renewal_and_displacement_signals_async(
    limit: int = 60,
    days_back: int = 120,
    min_award_usd: int = 1_000_000,
    renewal_horizon_days: int = 120,
) -> list[SignalEventIn]:
    """
    Concurrently fetches:
      1. 12/24/36-month USASpending federal contract renewal & expiration traps.
      2. openFDA Class I/II medical device recall displacement windows.
      3. openFDA Class I/II drug/CGMP enforcement displacement windows.
      4. FDA MedWatch safety/warning alert displacement signals (best-effort RSS).
    """
    contract_budget = max(12, limit // 2)
    fda_total = max(12, limit - contract_budget)
    device_budget = max(6, int(fda_total * 0.5))
    drug_budget = max(4, int(fda_total * 0.35))
    medwatch_budget = max(2, fda_total - device_budget - drug_budget)

    async with httpx.AsyncClient(timeout=35.0, headers=DEFAULT_HEADERS, follow_redirects=True) as client:
        contracts, dev_recalls, drug_enf, medwatch = await asyncio.gather(
            fetch_contract_renewal_traps_async(
                client,
                limit=contract_budget,
                min_award_usd=min_award_usd,
                renewal_horizon_days=renewal_horizon_days,
            ),
            _fetch_openfda_enforcement(
                client,
                OPENFDA_DEVICE_ENF_URL,
                source_system="openfda_device_enforcement",
                signal_type="fda_recall_displacement",
                domain_label="Medical Device",
                limit=device_budget,
                days_back=days_back,
            ),
            _fetch_openfda_enforcement(
                client,
                OPENFDA_DRUG_ENF_URL,
                source_system="openfda_drug_enforcement",
                signal_type="fda_cgmp_enforcement_displacement",
                domain_label="Pharma / CGMP",
                limit=drug_budget,
                days_back=days_back,
            ),
            _fetch_fda_medwatch_alerts(client, limit=medwatch_budget),
        )

    combined = (contracts + dev_recalls + drug_enf + medwatch)[:limit]
    logger.info(
        "Renewals & Displacement fetched %d signals (contracts=%d, device_recalls=%d, drug_cgmp=%d, medwatch=%d).",
        len(combined),
        len(contracts),
        len(dev_recalls),
        len(drug_enf),
        len(medwatch),
    )
    return combined


def fetch_renewal_and_displacement_signals(
    limit: int = 60,
    days_back: int = 120,
    min_award_usd: int = 1_000_000,
    renewal_horizon_days: int = 120,
) -> list[SignalEventIn]:
    """Synchronous wrapper for CLI/test invocation."""
    return asyncio.run(
        fetch_renewal_and_displacement_signals_async(
            limit=limit,
            days_back=days_back,
            min_award_usd=min_award_usd,
            renewal_horizon_days=renewal_horizon_days,
        )
    )
