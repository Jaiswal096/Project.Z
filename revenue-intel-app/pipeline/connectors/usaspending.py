from __future__ import annotations

import logging
import re
import time
from datetime import date, timedelta
from typing import Any

import httpx

from models import SignalEventIn

logger = logging.getLogger(__name__)

USASPENDING_URL = "https://api.usaspending.gov/api/v2/search/spending_by_award/"
DEFAULT_HEADERS = {
    "User-Agent": "RevenueIntelEngine/0.1 (public-record-pipeline)",
    "Content-Type": "application/json",
}
IGNORED_RECIPIENTS = {
    "MULTIPLE RECIPIENTS",
    "MISCELLANEOUS FOREIGN AWARDEES",
    "REDACTED DUE TO PII",
    "UNKNOWN",
}
REQUEST_FIELDS = [
    "Award ID",
    "Recipient Name",
    "Recipient UEI",
    "Award Amount",
    "Start Date",
    "End Date",
    "Awarding Agency",
    "Awarding Sub Agency",
    "Description",
    "Place of Performance City Code",
    "Place of Performance State Code",
    "NAICS Code",
]


def _normalize_date(raw: str | None) -> str | None:
    if not raw:
        return None
    s = raw.strip()[:10]
    return s if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else None


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(text.split()).strip()
    return cleaned if len(cleaned) <= max_len else f"{cleaned[: max_len - 3].rstrip()}..."


def _format_usd(amount: float) -> str:
    if amount >= 1_000_000_000:
        return f"${amount / 1_000_000_000:.2f}B"
    if amount >= 1_000_000:
        return f"${amount / 1_000_000:.2f}M"
    return f"${amount:,.0f}"


def fetch_usaspending_awards(
    limit: int = 75,
    days_back: int = 90,
    min_award_usd: int = 1_000_000,
) -> list[SignalEventIn]:
    """
    Fetches high-value federal procurement contract awards (>= min_award_usd)
    from USASpending.gov API v2. Award amount bounds are strictly integer per API spec.
    """
    end_dt = date.today()
    start_dt = end_dt - timedelta(days=max(30, days_back))

    events: list[SignalEventIn] = []
    page = 1
    page_size = min(100, max(10, limit))

    with httpx.Client(timeout=40.0, headers=DEFAULT_HEADERS) as client:
        while len(events) < limit and page <= 10:
            body = {
                "fields": REQUEST_FIELDS,
                "filters": {
                    "award_type_codes": ["A", "B", "C", "D"],
                    "time_period": [
                        {
                            "start_date": start_dt.isoformat(),
                            "end_date": end_dt.isoformat(),
                        }
                    ],
                    "award_amounts": [{"lower_bound": int(min_award_usd)}],
                },
                "sort": "Award Amount",
                "order": "desc",
                "limit": page_size,
                "page": page,
            }

            resp = _post_with_retry(client, USASPENDING_URL, body)
            if resp is None:
                break

            payload = resp.json()
            rows = payload.get("results", [])
            if not rows:
                break

            for row in rows:
                event = _parse_award(row, fallback_date=end_dt.isoformat())
                if event is not None:
                    events.append(event)
                if len(events) >= limit:
                    break

            if not (payload.get("page_metadata") or {}).get("hasNext", False):
                break
            page += 1
            time.sleep(0.4)

    logger.info("USASpending fetched %d federal prime contract awards.", len(events))
    return events


def _post_with_retry(
    client: httpx.Client, url: str, body: dict[str, Any], retries: int = 3
) -> httpx.Response | None:
    for attempt in range(retries):
        try:
            resp = client.post(url, json=body)
            if resp.status_code in (429, 500, 502, 503, 504):
                wait_s = 2 ** (attempt + 1)
                logger.warning("USASpending HTTP %s; retrying in %ds...", resp.status_code, wait_s)
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == retries - 1:
                logger.error("USASpending request failed after %d attempts: %s", retries, exc)
                return None
            time.sleep(2 ** (attempt + 1))
    return None


def _parse_award(row: dict[str, Any], fallback_date: str) -> SignalEventIn | None:
    recipient = " ".join(str(row.get("Recipient Name") or "").split()).strip()
    internal_id = str(row.get("generated_internal_id") or "").strip()
    if len(recipient) < 2 or recipient.upper() in IGNORED_RECIPIENTS or not internal_id:
        return None

    try:
        amount = float(row.get("Award Amount") or 0)
    except (TypeError, ValueError):
        return None
    if amount <= 0:
        return None

    start_date = _normalize_date(row.get("Start Date")) or fallback_date
    end_date = _normalize_date(row.get("End Date"))
    award_id = str(row.get("Award ID") or internal_id).strip()
    agency = " ".join(str(row.get("Awarding Agency") or "U.S. Federal Agency").split()).strip()
    sub_agency = " ".join(str(row.get("Awarding Sub Agency") or "").split()).strip()
    desc = " ".join(str(row.get("Description") or "").split()).strip()
    uei = str(row.get("Recipient UEI") or "").strip() or None
    state = str(row.get("Place of Performance State Code") or "").strip() or None
    naics = str(row.get("NAICS Code") or "").strip() or None

    usd_label = _format_usd(amount)
    title = _truncate(f"{usd_label} Federal Contract Award ({agency}) — {award_id}", 240)

    summary_parts = [
        f"{recipient} won a {usd_label} prime federal contract ({award_id}) from {agency}"
        + (f" / {sub_agency}." if sub_agency and sub_agency != agency else "."),
        f"Scope: {_truncate(desc, 220)}." if desc else "",
        f"NAICS: {naics}." if naics else "",
        f"Performance period: {start_date} to {end_date}."
        if end_date
        else f"Start date: {start_date}.",
        "Funded prime awards trigger immediate subcontractor onboarding, compliance, equipment, and operational software spend.",
    ]
    summary = " ".join(p for p in summary_parts if p)

    # Anchor hash to generated_internal_id + obligated amount so modifications create distinct signals
    canonical_payload = {
        "generated_internal_id": internal_id,
        "award_id": award_id,
        "recipient_name": recipient,
        "recipient_uei": uei,
        "award_amount": amount,
        "start_date": start_date,
        "end_date": end_date,
        "awarding_agency": agency,
        "naics_code": naics,
        "description": desc,
    }

    return SignalEventIn(
        company_name=recipient,
        hq_state=state,
        uei_or_ein=uei,
        vertical="public_infra",
        source_system="usaspending_awards",
        signal_type="federal_contract_award",
        event_date=start_date,
        title=title,
        summary=summary,
        source_url=f"https://www.usaspending.gov/award/{internal_id}",
        raw_payload=canonical_payload,
    )
