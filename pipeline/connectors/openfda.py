from __future__ import annotations

import logging
import os
import re
import time
from datetime import date, timedelta
from typing import Any

import httpx

from models import SignalEventIn

logger = logging.getLogger(__name__)

OPENFDA_510K_URL = "https://api.fda.gov/device/510k.json"
DEFAULT_HEADERS = {"User-Agent": "RevenueIntelEngine/0.1 (public-record-pipeline)"}


def _normalize_date(raw: str | None) -> str | None:
    if not raw:
        return None
    s = raw.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return s
    if re.fullmatch(r"\d{8}", s):
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    return None


def _clean_text(value: Any) -> str:
    if not value:
        return ""
    # Fix occasional Windows-1252 control bytes present in older CDRH filings
    text = str(value).replace("\x99", "™").replace("\xae", "®").replace("\x92", "'")
    return " ".join(text.split()).strip()


def _truncate(text: str, max_len: int) -> str:
    return text if len(text) <= max_len else f"{text[: max_len - 3].rstrip()}..."


def _build_fda_url(k_number: str) -> str:
    clean_id = k_number.strip().upper()
    if clean_id.startswith("DEN"):
        return f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/denovo.cfm?id={clean_id}"
    return f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID={clean_id}"


def fetch_openfda_clearances(limit: int = 75, days_back: int = 90) -> list[SignalEventIn]:
    """
    Fetches recent FDA 510(k) clearances and De Novo grants from openFDA.
    Optional env var: OPENFDA_API_KEY (raises rate limits from 1k to 120k req/day).
    """
    end_dt = date.today()
    start_dt = end_dt - timedelta(days=max(30, days_back))
    search_expr = f"decision_date:[{start_dt:%Y%m%d} TO {end_dt:%Y%m%d}]"
    api_key = os.getenv("OPENFDA_API_KEY", "").strip()

    events: list[SignalEventIn] = []
    skip = 0
    page_size = min(100, max(1, limit))

    with httpx.Client(timeout=30.0, headers=DEFAULT_HEADERS) as client:
        while len(events) < limit:
            params: dict[str, Any] = {
                "search": search_expr,
                "sort": "decision_date:desc",
                "limit": min(page_size, limit - len(events)),
                "skip": skip,
            }
            if api_key:
                params["api_key"] = api_key

            resp = _get_with_retry(client, OPENFDA_510K_URL, params)
            if resp is None or resp.status_code == 404:
                break

            payload = resp.json()
            rows = payload.get("results", [])
            if not rows:
                break

            for row in rows:
                event = _parse_row(row)
                if event is not None:
                    events.append(event)
                if len(events) >= limit:
                    break

            skip += len(rows)
            if len(rows) < page_size:
                break
            time.sleep(0.35)

    logger.info("openFDA fetched %d normalized device clearance records.", len(events))
    return events


def _get_with_retry(
    client: httpx.Client, url: str, params: dict[str, Any], retries: int = 3
) -> httpx.Response | None:
    for attempt in range(retries):
        try:
            resp = client.get(url, params=params)
            if resp.status_code == 404:
                return resp
            if resp.status_code in (429, 500, 502, 503, 504):
                wait_s = 2**attempt
                logger.warning("openFDA HTTP %s; retrying in %ds...", resp.status_code, wait_s)
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == retries - 1:
                logger.error("openFDA request failed after %d attempts: %s", retries, exc)
                return None
            time.sleep(2**attempt)
    return None


def _parse_row(row: dict[str, Any]) -> SignalEventIn | None:
    applicant = _clean_text(row.get("applicant"))
    k_number = _clean_text(row.get("k_number")).upper()
    decision_date = _normalize_date(row.get("decision_date"))
    if len(applicant) < 2 or not k_number or not decision_date:
        return None

    device_name = _clean_text(row.get("device_name")) or "Medical Device"
    is_denovo = k_number.startswith("DEN")
    signal_type = "fda_de_novo_grant" if is_denovo else "fda_510k_clearance"
    pathway_label = "De Novo Grant" if is_denovo else "510(k) Clearance"

    openfda_meta = row.get("openfda") or {}
    device_class = _clean_text(openfda_meta.get("device_class"))
    specialty = _clean_text(openfda_meta.get("medical_specialty_description"))
    product_code = _clean_text(row.get("product_code"))
    decision_desc = _clean_text(row.get("decision_description")) or "Cleared"
    date_received = _normalize_date(row.get("date_received"))

    city = _clean_text(row.get("city")) or None
    state = _clean_text(row.get("state")) or None

    title = _truncate(f"FDA {pathway_label} ({k_number}): {device_name}", 240)
    summary_parts = [
        f"{applicant} received FDA {pathway_label} ({decision_desc}) for {device_name} on {decision_date}.",
        f"Product code: {product_code}." if product_code else "",
        f"Class {device_class} ({specialty})." if device_class and specialty else "",
        (
            f"Submitted {date_received}; clearance unlocks commercialization, QA, ERP, and supply-chain rollout."
            if date_received
            else "Clearance unlocks commercialization, QA, ERP, and supply-chain rollout."
        ),
    ]
    summary = " ".join(p for p in summary_parts if p)

    # Strip personal contact field before storing raw payload
    sanitized_payload = {k: v for k, v in row.items() if k.lower() != "contact"}

    return SignalEventIn(
        company_name=applicant,
        hq_city=city,
        hq_state=state,
        vertical="healthcare",
        source_system="openfda_510k",
        signal_type=signal_type,
        event_date=decision_date,
        title=title,
        summary=summary,
        source_url=_build_fda_url(k_number),
        raw_payload=sanitized_payload,
    )
