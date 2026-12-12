from __future__ import annotations

import logging
import re
import time
from datetime import date, timedelta
from typing import Any

import httpx

from models import SignalEventIn

logger = logging.getLogger(__name__)

CT_V2_URL = "https://clinicaltrials.gov/api/v2/studies"
DEFAULT_HEADERS = {"User-Agent": "RevenueIntelEngine/0.1 (public-record-pipeline)"}
CT_FIELDS = (
    "NCTId|BriefTitle|OverallStatus|Phase|StudyType|EnrollmentCount|"
    "LeadSponsorName|LeadSponsorClass|Condition|LastUpdatePostDate|"
    "StartDate|PrimaryCompletionDate|LocationCity|LocationState|LocationCountry"
)


def _normalize_partial_date(raw: str | None) -> str | None:
    if not raw:
        return None
    s = raw.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return s
    if re.fullmatch(r"\d{4}-\d{2}", s):
        return f"{s}-01"
    if re.fullmatch(r"\d{4}", s):
        return f"{s}-01-01"
    return None


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(text.split()).strip()
    return cleaned if len(cleaned) <= max_len else f"{cleaned[: max_len - 3].rstrip()}..."


def fetch_clinical_trials(limit: int = 75, days_back: int = 90) -> list[SignalEventIn]:
    """
    Fetches recently updated industry-sponsored Phase 2 / Phase 3 interventional
    trials from ClinicalTrials.gov API v2 (no API key required).
    """
    cutoff = (date.today() - timedelta(days=max(14, days_back))).isoformat()
    advanced_filter = (
        f"AREA[LeadSponsorClass]INDUSTRY AND AREA[StudyType]INTERVENTIONAL "
        f"AND (AREA[Phase]PHASE2 OR AREA[Phase]PHASE3) "
        f"AND AREA[LastUpdatePostDate]RANGE[{cutoff},MAX]"
    )

    events: list[SignalEventIn] = []
    next_token: str | None = None
    page_size = min(100, max(10, limit))

    with httpx.Client(timeout=30.0, headers=DEFAULT_HEADERS) as client:
        while len(events) < limit:
            params: dict[str, Any] = {
                "filter.advanced": advanced_filter,
                "filter.overallStatus": "RECRUITING,NOT_YET_RECRUITING,ACTIVE_NOT_RECRUITING",
                "sort": "LastUpdatePostDate:desc",
                "fields": CT_FIELDS,
                "pageSize": page_size,
            }
            if next_token:
                params["pageToken"] = next_token

            resp = _get_with_retry(client, CT_V2_URL, params)
            if resp is None:
                break

            payload = resp.json()
            studies = payload.get("studies", [])
            if not studies:
                break

            for study in studies:
                event = _parse_study(study)
                if event is not None:
                    events.append(event)
                if len(events) >= limit:
                    break

            next_token = payload.get("nextPageToken")
            if not next_token:
                break
            time.sleep(1.0)  # Respect ClinicalTrials.gov robots.txt Crawl-delay: 1

    logger.info("ClinicalTrials.gov fetched %d industry Phase 2/3 trial signals.", len(events))
    return events


def _get_with_retry(
    client: httpx.Client, url: str, params: dict[str, Any], retries: int = 3
) -> httpx.Response | None:
    for attempt in range(retries):
        try:
            resp = client.get(url, params=params)
            if resp.status_code in (429, 500, 502, 503, 504):
                wait_s = 2 ** (attempt + 1)
                logger.warning(
                    "ClinicalTrials HTTP %s; retrying in %ds...", resp.status_code, wait_s
                )
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == retries - 1:
                logger.error("ClinicalTrials request failed after %d attempts: %s", retries, exc)
                return None
            time.sleep(2 ** (attempt + 1))
    return None


def _extract_us_location(proto: dict[str, Any]) -> tuple[str | None, str | None]:
    locations = (proto.get("contactsLocationsModule") or {}).get("locations") or []
    for loc in locations:
        if (loc.get("country") or "").lower() in ("united states", "us", "usa"):
            return loc.get("city"), loc.get("state")
    if locations:
        return locations[0].get("city"), locations[0].get("state")
    return None, None


def _parse_study(study: dict[str, Any]) -> SignalEventIn | None:
    proto = study.get("protocolSection") or {}
    ident = proto.get("identificationModule") or {}
    status_mod = proto.get("statusModule") or {}
    sponsor_mod = proto.get("sponsorCollaboratorsModule") or {}
    design_mod = proto.get("designModule") or {}
    cond_mod = proto.get("conditionsModule") or {}

    nct_id = (ident.get("nctId") or "").strip().upper()
    sponsor = (sponsor_mod.get("leadSponsor") or {}).get("name", "").strip()
    sponsor_class = (sponsor_mod.get("leadSponsor") or {}).get("class", "").upper()

    if not nct_id or len(sponsor) < 2 or sponsor_class != "INDUSTRY":
        return None

    event_date = _normalize_partial_date(
        (status_mod.get("lastUpdatePostDateStruct") or {}).get("date")
    )
    if not event_date:
        return None

    phases = [p.upper() for p in (design_mod.get("phases") or [])]
    if "PHASE3" in phases:
        signal_type = "clinical_trial_phase3"
        phase_label = "Phase 3"
    elif "PHASE2" in phases:
        signal_type = "clinical_trial_phase2"
        phase_label = "Phase 2"
    else:
        return None

    overall_status = (status_mod.get("overallStatus") or "ACTIVE").replace("_", " ").title()
    brief_title = (ident.get("briefTitle") or "Clinical Trial").strip()
    enrollment = (design_mod.get("enrollmentInfo") or {}).get("count")
    primary_completion = (status_mod.get("primaryCompletionDateStruct") or {}).get("date")
    conditions = ", ".join((cond_mod.get("conditions") or [])[:3])
    city, state = _extract_us_location(proto)

    title = _truncate(f"{phase_label} Trial ({nct_id}, {overall_status}): {brief_title}", 240)
    summary_parts = [
        f"{sponsor} updated an industry-sponsored {phase_label} study ({nct_id}) with status '{overall_status}' on {event_date}.",
        f"Indication: {conditions}." if conditions else "",
        (
            f"Target enrollment: {enrollment:,} patients."
            if isinstance(enrollment, int) and enrollment > 0
            else ""
        ),
        f"Primary completion est.: {primary_completion}." if primary_completion else "",
        "Active late-stage clinical progression drives CRO, eClinical, lab analytics, and patient-recruitment spend.",
    ]
    summary = " ".join(p for p in summary_parts if p)

    sanitized_payload = {
        "nct_id": nct_id,
        "sponsor": sponsor,
        "phases": phases,
        "overall_status": status_mod.get("overallStatus"),
        "last_update_post_date": event_date,
        "enrollment": enrollment,
        "conditions": cond_mod.get("conditions") or [],
        "primary_completion_date": primary_completion,
    }

    return SignalEventIn(
        company_name=sponsor,
        hq_city=city,
        hq_state=state,
        vertical="healthcare",
        source_system="clinicaltrials_v2",
        signal_type=signal_type,
        event_date=event_date,
        title=title,
        summary=summary,
        source_url=f"https://clinicaltrials.gov/study/{nct_id}",
        raw_payload=sanitized_payload,
    )
