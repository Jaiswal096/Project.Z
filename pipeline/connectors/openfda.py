from __future__ import annotations

import logging
import os
import re
import time
from datetime import date, timedelta
from typing import Any
from urllib.parse import quote

import httpx

from models import SignalEventIn

logger = logging.getLogger(__name__)

OPENFDA_510K_URL = "https://api.fda.gov/device/510k.json"
OPENFDA_PMA_URL = "https://api.fda.gov/device/pma.json"
OPENFDA_DEVICE_ENF_URL = "https://api.fda.gov/device/enforcement.json"
OPENFDA_DRUG_ENF_URL = "https://api.fda.gov/drug/enforcement.json"

DEFAULT_HEADERS = {"User-Agent": "SignalLedgerEngine/0.2 (public-record-pipeline)"}
OPENFDA_MAX_SKIP = 25_000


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
    text = str(value).replace("\x99", "™").replace("\xae", "®").replace("\x92", "'")
    return " ".join(text.split()).strip()


def _truncate(text: str, max_len: int) -> str:
    return text if len(text) <= max_len else f"{text[: max_len - 3].rstrip()}..."


def _build_510k_url(k_number: str) -> str:
    clean_id = k_number.strip().upper()
    if clean_id.startswith("DEN"):
        return f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/denovo.cfm?id={clean_id}"
    return f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID={clean_id}"


def _build_pma_url(pma_number: str, supplement_number: str | None = None) -> str:
    clean_pma = pma_number.strip().upper()
    if supplement_number:
        return (
            f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?"
            f"id={clean_pma}{supplement_number.strip().upper()}"
        )
    return f"https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id={clean_pma}"


def _get_api_key() -> str:
    key = os.getenv("OPENFDA_API_KEY", "").strip()
    return "" if not key or key == "REPLACE_WITH_YOUR_KEY" else key


def _get_with_retry(
    client: httpx.Client, url: str, params: dict[str, Any], retries: int = 4
) -> httpx.Response | None:
    for attempt in range(retries):
        try:
            resp = client.get(url, params=params)
            if resp.status_code == 404:
                return resp
            if resp.status_code in (429, 500, 502, 503, 504):
                retry_after = resp.headers.get("Retry-After", "").strip()
                wait_s = float(retry_after) if retry_after.isdigit() else 1.5 * (2**attempt)
                logger.warning("openFDA HTTP %s (%s); retrying in %.1fs...", resp.status_code, url, wait_s)
                time.sleep(min(wait_s, 30.0))
                continue
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == retries - 1:
                logger.error("openFDA request failed after %d attempts (%s): %s", retries, url, exc)
                return None
            time.sleep(1.5 * (2**attempt))
    return None


def _paginate_openfda(
    client: httpx.Client,
    url: str,
    search_expr: str,
    sort_field: str,
    max_records: int,
) -> list[dict[str, Any]]:
    api_key = _get_api_key()
    collected: list[dict[str, Any]] = []
    skip = 0
    page_size = min(1000, max(1, max_records))

    while len(collected) < max_records and skip < OPENFDA_MAX_SKIP:
        batch_limit = min(page_size, max_records - len(collected), OPENFDA_MAX_SKIP - skip)
        if batch_limit <= 0:
            break
        params: dict[str, Any] = {
            "search": search_expr,
            "sort": sort_field,
            "limit": batch_limit,
            "skip": skip,
        }
        if api_key:
            params["api_key"] = api_key

        resp = _get_with_retry(client, url, params)
        if resp is None or resp.status_code == 404:
            break

        rows = resp.json().get("results") or []
        if not rows:
            break

        collected.extend(rows)
        skip += len(rows)
        if len(rows) < batch_limit:
            break
        time.sleep(0.35 if api_key else 0.6)

    return collected


def _parse_510k_row(row: dict[str, Any]) -> SignalEventIn | None:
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

    # Compact payload avoids bloated text blobs across 3,000+ CDRH records
    compact_payload = {
        "k_number": k_number,
        "applicant": applicant,
        "decision_date": decision_date,
        "date_received": date_received,
        "decision_description": decision_desc,
        "device_name": device_name,
        "product_code": product_code,
        "device_class": device_class,
        "medical_specialty_description": specialty,
        "city": city,
        "state": state,
    }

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
        source_url=_build_510k_url(k_number),
        raw_payload=compact_payload,
    )


def _parse_pma_row(row: dict[str, Any]) -> SignalEventIn | None:
    applicant = _clean_text(row.get("applicant"))
    pma_number = _clean_text(row.get("pma_number")).upper()
    decision_date = _normalize_date(row.get("decision_date"))
    if len(applicant) < 2 or not pma_number or not decision_date:
        return None

    supp = _clean_text(row.get("supplement_number")).upper()
    pma_key = f"{pma_number}/{supp}" if supp else pma_number
    trade_name = _clean_text(row.get("trade_name"))
    generic_name = _clean_text(row.get("generic_name"))
    device_label = trade_name or generic_name or "Class III Device"
    decision_code = _clean_text(row.get("decision_code")).upper() or "APPR"
    supp_type = _clean_text(row.get("supplement_type"))
    supp_reason = _clean_text(row.get("supplement_reason"))
    specialty = _clean_text(row.get("advisory_committee_description"))
    product_code = _clean_text(row.get("product_code"))
    city = _clean_text(row.get("city")) or None
    state = _clean_text(row.get("state")) or None

    action_label = "PMA Supplement" if supp else "PMA Approval"
    title = _truncate(f"FDA {action_label} ({pma_key}): {device_label}", 240)
    summary_parts = [
        f"{applicant} received FDA {action_label} ({decision_code}) for {device_label} on {decision_date}.",
        f"Specialty: {specialty}." if specialty else "",
        f"Supplement track: {supp_type}." if supp_type else "",
        f"Operational change: {_truncate(supp_reason, 160)}." if supp_reason else "",
        "FDA Premarket Approval events trigger commercial launch scaling, QMS audits, sterilization/packaging qualification, and supply-chain spend.",
    ]
    summary = " ".join(p for p in summary_parts if p)

    compact_payload = {
        "pma_key": pma_key,
        "pma_number": pma_number,
        "supplement_number": supp or None,
        "applicant": applicant,
        "decision_date": decision_date,
        "decision_code": decision_code,
        "trade_name": trade_name or None,
        "generic_name": generic_name or None,
        "product_code": product_code or None,
        "supplement_type": supp_type or None,
        "supplement_reason": _truncate(supp_reason, 200) if supp_reason else None,
        "city": city,
        "state": state,
    }

    return SignalEventIn(
        company_name=applicant,
        hq_city=city,
        hq_state=state,
        vertical="healthcare",
        source_system="openfda_pma",
        signal_type="fda_pma_approval",
        event_date=decision_date,
        title=title,
        summary=summary,
        source_url=_build_pma_url(pma_number, supp or None),
        raw_payload=compact_payload,
    )


def _parse_enforcement_rows(
    rows: list[dict[str, Any]],
    endpoint_url: str,
    source_system: str,
    signal_type: str,
    domain_label: str,
    max_events: int,
) -> list[SignalEventIn]:
    events: list[SignalEventIn] = []
    seen_firm_event: set[str] = set()

    for row in rows:
        firm = _clean_text(row.get("recalling_firm"))
        recall_num = _clean_text(row.get("recall_number"))
        if len(firm) < 2 or not recall_num or recall_num.upper() == "N/A":
            continue

        event_id = _clean_text(row.get("event_id")) or recall_num
        dedupe_key = f"{firm.lower()}:{event_id}"
        if dedupe_key in seen_firm_event:
            continue
        seen_firm_event.add(dedupe_key)

        report_date = _normalize_date(row.get("report_date")) or _normalize_date(
            row.get("recall_initiation_date")
        )
        if not report_date:
            continue

        classification = _clean_text(row.get("classification")) or "Class II"
        status = _clean_text(row.get("status")) or "Ongoing"
        reason = _truncate(_clean_text(row.get("reason_for_recall")) or "Quality or regulatory deviation", 220)
        product = _truncate(_clean_text(row.get("product_description")) or domain_label, 140)
        city = _clean_text(row.get("city")) or None
        state = _clean_text(row.get("state")) or None
        voluntary = _clean_text(row.get("voluntary_mandated"))

        title = _truncate(
            f"FDA {classification} {domain_label} Recall ({recall_num}): {firm}",
            240,
        )
        summary_parts = [
            f"{firm} logged an FDA {classification} {domain_label.lower()} enforcement recall ({recall_num}, status: {status}) reported {report_date}.",
            f"Product: {product}.",
            f"Root cause / reason: {reason}.",
            f"Action: {voluntary}." if voluntary else "",
            "High-severity recalls trigger immediate QMS/CAPA remediation spend and open competitor displacement windows across hospital and commercial accounts.",
        ]
        summary = " ".join(p for p in summary_parts if p)

        encoded_num = quote(f'"{recall_num}"', safe="")
        source_url = f"{endpoint_url}?search=recall_number:{encoded_num}"

        compact_payload = {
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
                raw_payload=compact_payload,
            )
        )
        if len(events) >= max_events:
            break

    return events


def fetch_openfda_clearances(limit: int = 3500, days_back: int = 365) -> list[SignalEventIn]:
    """
    Fetches paginated FDA 510(k) clearances and De Novo grants (limit=1000 pages)
    across the requested lookback horizon.
    """
    end_dt = date.today()
    start_dt = end_dt - timedelta(days=max(14, days_back))
    search_expr = f"decision_date:[{start_dt:%Y%m%d} TO {end_dt:%Y%m%d}]"

    with httpx.Client(timeout=30.0, headers=DEFAULT_HEADERS) as client:
        rows = _paginate_openfda(
            client,
            OPENFDA_510K_URL,
            search_expr=search_expr,
            sort_field="decision_date:desc",
            max_records=limit,
        )

    events = [ev for row in rows if (ev := _parse_510k_row(row)) is not None]
    logger.info("openFDA 510(k)/De Novo fetched %d normalized records.", len(events))
    return events


def fetch_openfda_healthcare_signals(
    limit: int = 6000,
    days_back: int = 365,
    incremental: bool = False,
) -> list[SignalEventIn]:
    """
    Fetches the full MedTech & BioPharma openFDA regulatory stack across the last 12 months
    using limit=1000 pagination:
      - Device 510(k) clearances & De Novo grants (/device/510k.json)
      - Device PMA approvals & supplements (/device/pma.json)
      - Device Class I/II recalls (/device/enforcement.json)
      - Drug Class I/II recalls & CGMP enforcement (/drug/enforcement.json)
    """
    effective_days = min(days_back, 14) if incremental else max(30, days_back)
    effective_limit = min(limit, 800) if incremental else limit

    end_dt = date.today()
    start_dt = end_dt - timedelta(days=effective_days)
    decision_expr = f"decision_date:[{start_dt:%Y%m%d} TO {end_dt:%Y%m%d}]"
    recall_expr = (
        f"report_date:[{start_dt:%Y%m%d} TO {end_dt:%Y%m%d}] "
        f'AND (classification:"Class I" OR classification:"Class II")'
    )

    budget_510k = max(250, int(effective_limit * 0.50))
    budget_pma = max(150, int(effective_limit * 0.22))
    budget_dev_rec = max(100, int(effective_limit * 0.18))
    budget_drug_rec = max(50, effective_limit - budget_510k - budget_pma - budget_dev_rec)

    all_events: list[SignalEventIn] = []

    with httpx.Client(timeout=35.0, headers=DEFAULT_HEADERS) as client:
        rows_510k = _paginate_openfda(
            client, OPENFDA_510K_URL, decision_expr, "decision_date:desc", budget_510k
        )
        all_events.extend(ev for r in rows_510k if (ev := _parse_510k_row(r)) is not None)

        rows_pma = _paginate_openfda(
            client, OPENFDA_PMA_URL, decision_expr, "decision_date:desc", budget_pma
        )
        all_events.extend(ev for r in rows_pma if (ev := _parse_pma_row(r)) is not None)

        # Enforcement API contains multiple lots per recall event_id -> over-fetch slightly before dedupe
        rows_dev_rec = _paginate_openfda(
            client,
            OPENFDA_DEVICE_ENF_URL,
            recall_expr,
            "report_date:desc",
            min(budget_dev_rec * 2, 2500),
        )
        dev_rec_events = _parse_enforcement_rows(
            rows_dev_rec,
            OPENFDA_DEVICE_ENF_URL,
            "openfda_device_enforcement",
            "fda_recall_displacement",
            "Medical Device",
            max_events=budget_dev_rec,
        )
        all_events.extend(dev_rec_events)

        rows_drug_rec = _paginate_openfda(
            client,
            OPENFDA_DRUG_ENF_URL,
            recall_expr,
            "report_date:desc",
            min(budget_drug_rec * 2, 1200),
        )
        drug_rec_events = _parse_enforcement_rows(
            rows_drug_rec,
            OPENFDA_DRUG_ENF_URL,
            "openfda_drug_enforcement",
            "fda_cgmp_enforcement_displacement",
            "Pharma / CGMP",
            max_events=budget_drug_rec,
        )
        all_events.extend(drug_rec_events)

    logger.info(
        "openFDA Healthcare bundle fetched %d signals (510k=%d, pma=%d, dev_recalls=%d, drug_recalls=%d).",
        len(all_events),
        len(rows_510k),
        len(rows_pma),
        len(dev_rec_events),
        len(drug_rec_events),
    )
    return all_events[:effective_limit]
