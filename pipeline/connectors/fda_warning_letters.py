from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Literal

import httpx
from bs4 import BeautifulSoup
from pydantic import BaseModel, Field

from models import SignalEventIn

logger = logging.getLogger("connectors.fda_warning_letters")

REPO_ROOT = Path(__file__).resolve().parents[2]
CACHE_PATH = REPO_ROOT / "data" / "fda_warning_letters_cache.json"
DEFAULT_WARNING_MODEL = (
    os.getenv("GEMINI_WARNING_MODEL")
    or os.getenv("GEMINI_ENGINE_MODEL")
    or os.getenv("GEMINI_AUDIT_MODEL")
    or "gemini-3.5-flash-lite"
)

FDA_WL_AJAX_URL = "https://www.fda.gov/datatables/views/ajax"
FDA_WL_BASE_URL = "https://www.fda.gov"
FDA_WL_INDEX_URL = (
    "https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations"
    "/compliance-actions-and-activities/warning-letters"
)

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": FDA_WL_INDEX_URL,
}

# Exact required normalized tags for Step 1.3
DeficiencyCategory = Literal[
    "CAPA",
    "Design Controls",
    "Data Integrity",
    "Quality Unit",
    "Process Validation",
    "Supplier Oversight",
    "Complaints",
    "cGMP",
]

ALLOWED_CATEGORIES: tuple[str, ...] = (
    "CAPA",
    "Design Controls",
    "Data Integrity",
    "Quality Unit",
    "Process Validation",
    "Supplier Oversight",
    "Complaints",
    "cGMP",
)

CFR_REGEX = re.compile(r"21\s*CFR\s*\d+\.\d+(?:\([a-z0-9]+\))?", re.IGNORECASE)

CENTER_MATCHERS: tuple[tuple[str, str], ...] = (
    ("center for devices and radiological health", "CDRH"),
    ("cdrh", "CDRH"),
    ("center for drug evaluation and research", "CDER"),
    ("cder", "CDER"),
    ("center for biologics evaluation and research", "CBER"),
    ("cber", "CBER"),
)

EXCLUDED_OFFICE_TOKENS = ("tobacco", "food", "veterinary", "cfsan", "cvm", "ctp", "import")

US_STATE_MAP: dict[str, str] = {
    "AL": "AL", "AK": "AK", "AZ": "AZ", "AR": "AR", "CA": "CA", "CO": "CO", "CT": "CT",
    "DE": "DE", "FL": "FL", "GA": "GA", "HI": "HI", "ID": "ID", "IL": "IL", "IN": "IN",
    "IA": "IA", "KS": "KS", "KY": "KY", "LA": "LA", "ME": "ME", "MD": "MD", "MA": "MA",
    "MI": "MI", "MN": "MN", "MS": "MS", "MO": "MO", "MT": "MT", "NE": "NE", "NV": "NV",
    "NH": "NH", "NJ": "NJ", "NM": "NM", "NY": "NY", "NC": "NC", "ND": "ND", "OH": "OH",
    "OK": "OK", "OR": "OR", "PA": "PA", "RI": "RI", "SC": "SC", "SD": "SD", "TN": "TN",
    "TX": "TX", "UT": "UT", "VT": "VT", "VA": "VA", "WA": "WA", "WV": "WV", "WI": "WI",
    "WY": "WY", "DC": "DC",
}


class WarningLetterExtraction(BaseModel):
    cfr_citations: list[str] = Field(default_factory=list, max_length=16)
    deficiency_categories: list[DeficiencyCategory] = Field(default_factory=list, max_length=6)
    remediation_urgency: Literal["critical", "high", "moderate"] = "high"
    summary: str = Field(min_length=20, max_length=550)


@dataclass
class WarningLetterIndexRow:
    company_name: str
    source_url: str
    issuing_office: str
    center_code: Literal["CDRH", "CDER", "CBER"]
    posted_date: str
    issue_date: str
    subject: str
    cms_case_number: str | None


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(str(text or "").split()).strip()
    return cleaned if len(cleaned) <= max_len else f"{cleaned[: max_len - 3].rstrip()}..."


def _normalize_cfr(raw: str) -> str:
    compact = re.sub(r"\s+", " ", raw.strip())
    return re.sub(r"^21\s*cfr", "21 CFR", compact, flags=re.IGNORECASE)


def extract_cfr_citations_regex(text: str) -> list[str]:
    seen: dict[str, None] = {}
    for match in CFR_REGEX.findall(text or ""):
        norm = _normalize_cfr(match)
        # Keep top-level or first-paragraph clause concisely
        if norm not in seen:
            seen[norm] = None
        if len(seen) >= 12:
            break
    return list(seen.keys())


def classify_deficiency_categories_deterministic(
    letter_text: str,
    subject: str,
    cfr_citations: list[str],
) -> list[DeficiencyCategory]:
    corpus = f"{subject}\n{letter_text[:12000]}".lower()
    cfr_joined = " ".join(cfr_citations).lower()
    tags: list[DeficiencyCategory] = []

    def _add(tag: DeficiencyCategory) -> None:
        if tag not in tags:
            tags.append(tag)

    if "820.100" in cfr_joined or "corrective and preventive action" in corpus or re.search(r"\bcapa\b", corpus):
        _add("CAPA")
    if "820.30" in cfr_joined or "design control" in corpus or "design validation" in corpus:
        _add("Design Controls")
    if (
        "211.68" in cfr_joined
        or "part 11" in corpus
        or "data integrity" in corpus
        or "audit trail" in corpus
        or "alcoa" in corpus
    ):
        _add("Data Integrity")
    if (
        "211.22" in cfr_joined
        or "820.20" in cfr_joined
        or "quality control unit" in corpus
        or "quality unit" in corpus
    ):
        _add("Quality Unit")
    if (
        "820.75" in cfr_joined
        or "211.110" in cfr_joined
        or "process validation" in corpus
        or "sterilization validation" in corpus
    ):
        _add("Process Validation")
    if (
        "820.50" in cfr_joined
        or "211.84" in cfr_joined
        or "purchasing control" in corpus
        or "supplier" in corpus
    ):
        _add("Supplier Oversight")
    if (
        "820.198" in cfr_joined
        or "803." in cfr_joined
        or "complaint" in corpus
        or "mdr" in corpus
        or "medical device report" in corpus
    ):
        _add("Complaints")
    if (
        "211." in cfr_joined
        or "820." in cfr_joined
        or "cgmp" in corpus
        or "current good manufacturing" in corpus
        or "quality system" in corpus
        or "adulterated" in corpus
    ):
        _add("cGMP")

    if not tags:
        _add("cGMP")
    return tags[:5]


def classify_remediation_urgency_deterministic(
    letter_text: str,
    subject: str,
    cfr_citations: list[str],
    categories: list[DeficiencyCategory],
) -> Literal["critical", "high", "moderate"]:
    corpus = f"{subject}\n{letter_text[:12000]}".lower()
    if (
        "data integrity" in categories
        or "steril" in corpus
        or "contamination" in corpus
        or "import alert" in corpus
        or "injunction" in corpus
        or len(cfr_citations) >= 5
    ):
        return "critical"
    if (
        len(cfr_citations) >= 1
        or any(k in corpus for k in ("cgmp", "qsr", "capa", "adulterated", "lacks pma", "510(k)"))
    ):
        return "high"
    return "moderate"


def extract_deterministic(
    row: WarningLetterIndexRow,
    letter_text: str,
) -> WarningLetterExtraction:
    cfrs = extract_cfr_citations_regex(letter_text)
    categories = classify_deficiency_categories_deterministic(letter_text, row.subject, cfrs)
    urgency = classify_remediation_urgency_deterministic(letter_text, row.subject, cfrs, categories)

    cfr_note = f" citing {', '.join(cfrs[:4])}" if cfrs else ""
    cat_note = f" across {', '.join(categories[:3])}" if categories else ""
    subj_clean = row.subject.replace("/", ", ") if row.subject else "regulatory compliance gaps"
    summary = _truncate(
        f"{row.center_code} issued Warning Letter{' (CMS ' + row.cms_case_number + ')' if row.cms_case_number else ''} "
        f"to {row.company_name}{cfr_note} ({subj_clean}). "
        f"Triggers {urgency}-urgency quality remediation spend{cat_note}.",
        520,
    )
    return WarningLetterExtraction(
        cfr_citations=cfrs,
        deficiency_categories=categories,
        remediation_urgency=urgency,
        summary=summary,
    )


def _match_commercial_center(issuing_office: str) -> Literal["CDRH", "CDER", "CBER"] | None:
    lower = issuing_office.strip().lower()
    if not lower or any(bad in lower for bad in EXCLUDED_OFFICE_TOKENS):
        return None
    for pattern, code in CENTER_MATCHERS:
        if pattern in lower:
            return code  # type: ignore[return-value]
    return None


def _parse_time_cell(html_cell: str) -> str | None:
    if not html_cell:
        return None
    m = re.search(r'datetime="(\d{4}-\d{2}-\d{2})', html_cell)
    if m:
        return m.group(1)
    m2 = re.search(r"(\d{2})/(\d{2})/(\d{4})", html_cell)
    if m2:
        mm, dd, yyyy = m2.groups()
        return f"{yyyy}-{mm}-{dd}"
    return None


def _extract_cms_number(url_or_slug: str, text: str = "") -> str | None:
    m_slug = re.search(r"-(\d{5,8})-\d{8}/?$", url_or_slug.strip())
    if m_slug:
        return m_slug.group(1)
    m_text = re.search(r"(?:MARCS-CMS|CMS)\s*#?\s*:?\s*(\d{5,8})", text, re.IGNORECASE)
    if m_text:
        return m_text.group(1)
    return None


def _parse_index_row(raw_row: list[Any]) -> WarningLetterIndexRow | None:
    if not isinstance(raw_row, list) or len(raw_row) < 5:
        return None
    posted_date = _parse_time_cell(str(raw_row[0] or ""))
    issue_date = _parse_time_cell(str(raw_row[1] or "")) or posted_date
    if not posted_date or not issue_date:
        return None

    issuing_office = BeautifulSoup(str(raw_row[3] or ""), "html.parser").get_text(" ", strip=True)
    center_code = _match_commercial_center(issuing_office)
    if center_code is None:
        return None

    link_soup = BeautifulSoup(str(raw_row[2] or ""), "html.parser")
    anchor = link_soup.find("a", href=True)
    if anchor is None:
        return None
    company_name = _truncate(anchor.get_text(" ", strip=True), 180)
    href = str(anchor["href"]).strip()
    if not company_name or not href:
        return None

    source_url = href if href.startswith("http") else f"{FDA_WL_BASE_URL}{href}"
    subject = BeautifulSoup(str(raw_row[4] or ""), "html.parser").get_text(" ", strip=True)
    cms_num = _extract_cms_number(source_url)

    return WarningLetterIndexRow(
        company_name=company_name,
        source_url=source_url,
        issuing_office=issuing_office,
        center_code=center_code,
        posted_date=posted_date,
        issue_date=issue_date,
        subject=subject,
        cms_case_number=cms_num,
    )


def _strip_letter_html(html: str) -> tuple[str, str | None, str | None, str | None]:
    """
    Strip FDA site chrome/boilerplate and return:
    (clean_text[:12000], hq_city, hq_state, cms_case_number)
    """
    soup = BeautifulSoup(html, "html.parser")

    hq_city: str | None = None
    hq_state: str | None = None

    addr_block = soup.find(class_=re.compile(r"address", re.IGNORECASE))
    if addr_block:
        lines = [ln.strip(" ,\t\r") for ln in addr_block.get_text("\n").splitlines() if ln.strip(" ,\t\r")]
        for i, tok in enumerate(lines):
            upper = tok.upper()
            if upper in US_STATE_MAP and i >= 1:
                hq_state = US_STATE_MAP[upper]
                prev_tok = lines[i - 1]
                if not re.search(r"\d", prev_tok) and len(prev_tok) <= 50:
                    hq_city = prev_tok
                break

    main = soup.find("main") or soup.find("article") or soup
    for noise in main.find_all(["nav", "header", "footer", "script", "style", "aside", "form"]):
        noise.decompose()

    clean_lines = [line.strip() for line in main.get_text("\n").splitlines() if line.strip()]
    clean_text = "\n".join(clean_lines)[:48000]
    cms_from_body = _extract_cms_number("", clean_text[:2500])

    if not hq_state:
        # Lightweight fallback from Recipient block text ("Coppell, TX 75019")
        m_loc = re.search(r"\n([A-Za-z .'-]{2,40})\n,\n([A-Z]{2})\n\d{5}", clean_text[:1500])
        if m_loc and m_loc.group(2) in US_STATE_MAP:
            hq_city = m_loc.group(1).strip()
            hq_state = m_loc.group(2)

    return clean_text, hq_city, hq_state, cms_from_body


def _load_disk_cache(cache_file: Path | None) -> dict[str, dict[str, Any]]:
    if not cache_file or not cache_file.exists():
        return {}
    try:
        raw = json.loads(cache_file.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_disk_cache(cache_file: Path | None, cache_data: dict[str, dict[str, Any]]) -> None:
    if not cache_file:
        return
    try:
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(
            json.dumps(cache_data, indent=2, sort_keys=True),
            encoding="utf-8",
        )
    except OSError as exc:
        logger.debug("Could not write FDA warning-letter cache (%s): %s", cache_file, exc)


def _cache_keys(row: WarningLetterIndexRow) -> tuple[str, ...]:
    keys = [row.source_url]
    if row.cms_case_number:
        keys.append(f"cms:{row.cms_case_number}")
    return tuple(keys)


def _extract_with_gemini_sync(
    genai_client: Any,
    row: WarningLetterIndexRow,
    letter_text: str,
) -> WarningLetterExtraction:
    from google.genai import types

    wl_idx = letter_text.find("WARNING LETTER")
    excerpt = letter_text[max(0, wl_idx) : max(0, wl_idx) + 12000]

    prompt = (
        "Extract structured regulatory deficiency telemetry from this FDA Warning Letter.\n"
        "STRICT RULES:\n"
        "1. `cfr_citations`: extract ONLY explicit 21 CFR section citations explicitly stated in the letter text "
        "(e.g. '21 CFR 820.30', '21 CFR 211.68'). Return [] if none appear.\n"
        "2. `deficiency_categories`: choose 1 to 5 matching normalized tags strictly from "
        '["CAPA", "Design Controls", "Data Integrity", "Quality Unit", "Process Validation", "Supplier Oversight", "Complaints", "cGMP"].\n'
        "3. `remediation_urgency`: lowercase 'critical', 'high', or 'moderate'.\n"
        "4. `summary`: 1-2 crisp executive sentences describing exact violations and remediation software/consulting spend implied.\n\n"
        f"Company: {row.company_name}\n"
        f"Issuing Office: {row.issuing_office} ({row.center_code})\n"
        f"Issue Date: {row.issue_date} | Posted Date: {row.posted_date}\n"
        f"Subject: {row.subject}\n\n"
        f"Letter Excerpt (first 12,000 chars):\n{excerpt}"
    )

    resp = genai_client.models.generate_content(
        model=DEFAULT_WARNING_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.1,
            response_mime_type="application/json",
            response_schema=WarningLetterExtraction,
        ),
    )

    if getattr(resp, "parsed", None) is not None:
        parsed = resp.parsed
        ext = (
            parsed
            if isinstance(parsed, WarningLetterExtraction)
            else WarningLetterExtraction.model_validate(parsed)
        )
    elif resp.text:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", resp.text.strip())
        ext = WarningLetterExtraction.model_validate_json(cleaned)
    else:
        raise RuntimeError("Empty Gemini response for warning letter.")

    # Merge deterministic regex CFR citations across the full stripped letter so nothing is missed
    regex_cfrs = extract_cfr_citations_regex(letter_text)
    merged_cfrs: list[str] = []
    seen_cfr: set[str] = set()
    for cfr in [*regex_cfrs, *ext.cfr_citations]:
        norm = _normalize_cfr(cfr)
        if re.match(r"^21 CFR \d+\.\d+", norm, re.IGNORECASE) and norm not in seen_cfr:
            seen_cfr.add(norm)
            merged_cfrs.append(norm)

    det_cats = classify_deficiency_categories_deterministic(letter_text, row.subject, merged_cfrs)
    valid_cats: list[DeficiencyCategory] = []
    for c in [*ext.deficiency_categories, *det_cats]:
        if c in ALLOWED_CATEGORIES and c not in valid_cats:
            valid_cats.append(c)

    urgency_norm = str(ext.remediation_urgency).strip().lower()
    if urgency_norm not in ("critical", "high", "moderate"):
        urgency_norm = classify_remediation_urgency_deterministic(
            letter_text, row.subject, merged_cfrs, valid_cats
        )

    return WarningLetterExtraction(
        cfr_citations=merged_cfrs[:12],
        deficiency_categories=valid_cats[:5] or ["cGMP"],
        remediation_urgency=urgency_norm,  # type: ignore[arg-type]
        summary=_truncate(ext.summary, 520),
    )


async def _fetch_index_rows(
    client: httpx.AsyncClient,
    *,
    limit: int,
    days_back: int,
) -> list[WarningLetterIndexRow]:
    cutoff_iso = (date.today() - timedelta(days=days_back)).isoformat()
    matched: list[WarningLetterIndexRow] = []
    seen_urls: set[str] = set()
    page_size = 100
    max_pages = 8

    for page_idx in range(max_pages):
        start = page_idx * page_size
        params = {
            "view_name": "warning_letter_solr_index",
            "view_display_id": "warning_letter_solr_block",
            "draw": str(page_idx + 1),
            "start": str(start),
            "length": str(page_size),
        }

        payload: dict[str, Any] | None = None
        for attempt in range(3):
            try:
                resp = await client.get(FDA_WL_AJAX_URL, params=params)
                if resp.status_code == 200:
                    payload = resp.json()
                    break
                if resp.status_code in (403, 429, 500, 502, 503, 504):
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue
                break
            except (httpx.RequestError, ValueError):
                await asyncio.sleep(1.0 * (2**attempt))

        if not payload:
            break
        raw_rows = payload.get("data") or []
        if not raw_rows:
            break

        reached_cutoff = False
        for raw_row in raw_rows:
            row = _parse_index_row(raw_row)
            if row is None:
                # Check raw posted_date cell even on excluded offices so we know when we passed cutoff
                if isinstance(raw_row, list) and len(raw_row) > 0:
                    pdate = _parse_time_cell(str(raw_row[0] or ""))
                    if pdate and pdate < cutoff_iso:
                        reached_cutoff = True
                continue
            if row.posted_date < cutoff_iso:
                reached_cutoff = True
                continue
            if row.source_url in seen_urls:
                continue
            seen_urls.add(row.source_url)
            matched.append(row)
            if len(matched) >= limit:
                return matched

        if reached_cutoff or len(raw_rows) < page_size:
            break

    return matched


async def _fetch_letter_detail(
    sem: asyncio.Semaphore,
    client: httpx.AsyncClient,
    url: str,
) -> tuple[str, str | None, str | None, str | None]:
    async with sem:
        for attempt in range(3):
            try:
                await asyncio.sleep(0.12)
                resp = await client.get(url)
                if resp.status_code == 200:
                    return _strip_letter_html(resp.text)
                if resp.status_code in (429, 500, 502, 503, 504):
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue
                if resp.status_code == 403 and attempt == 0:
                    await asyncio.sleep(0.8)
                    continue
                return "", None, None, None
            except httpx.RequestError:
                await asyncio.sleep(0.8 * (2**attempt))
    return "", None, None, None


async def fetch_fda_warning_letters_async(
    limit: int = 120,
    days_back: int = 365,
    incremental: bool = False,
    known_extractions: dict[str, dict[str, Any]] | None = None,
    cache_file: Path | None = CACHE_PATH,
    max_gemini_calls: int = 60,
) -> list[SignalEventIn]:
    """
    Fetch recent CDRH / CDER / CBER FDA Warning Letters, extract structured 21 CFR
    citations & deficiency categories via Gemini 2.5 Flash (with regex fallback +
    cache by source_url / cms_case_number), and return SignalEventIn objects.
    """
    effective_days = min(days_back, 14) if incremental else days_back
    effective_limit = min(limit, 35) if incremental else min(limit, 150)

    disk_cache = _load_disk_cache(cache_file)
    if known_extractions:
        for k, v in known_extractions.items():
            disk_cache.setdefault(k, v)

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    genai_client = None
    if api_key and api_key != "REPLACE_WITH_YOUR_KEY":
        try:
            from google import genai

            genai_client = genai.Client(api_key=api_key)
        except Exception as exc:
            logger.warning("Gemini client unavailable for FDA warning letters (%s); using regex fallback.", exc)

    http_sem = asyncio.Semaphore(4)
    gemini_sem = asyncio.Semaphore(4)
    gemini_calls_used = 0
    cache_dirty = False

    async with httpx.AsyncClient(headers=BROWSER_HEADERS, timeout=18.0, follow_redirects=True) as client:
        rows = await _fetch_index_rows(client, limit=effective_limit, days_back=effective_days)
        logger.info(
            "FDA Warning Letters index returned %d CDRH/CDER/CBER letters (days_back=%d).",
            len(rows),
            effective_days,
        )
        if not rows:
            return []

        async def _process_row(row: WarningLetterIndexRow) -> SignalEventIn:
            nonlocal gemini_calls_used, cache_dirty

            cached_entry: dict[str, Any] | None = None
            for ck in _cache_keys(row):
                if ck in disk_cache:
                    cached_entry = disk_cache[ck]
                    break

            hq_city: str | None = None
            hq_state: str | None = None

            if cached_entry and isinstance(cached_entry.get("summary"), str):
                hq_city = cached_entry.get("hq_city")
                hq_state = cached_entry.get("hq_state")
                cms_num = cached_entry.get("cms_case_number") or row.cms_case_number
                if cms_num:
                    row.cms_case_number = str(cms_num)
                extraction = WarningLetterExtraction(
                    cfr_citations=[str(c) for c in cached_entry.get("cfr_citations", [])][:12],
                    deficiency_categories=[
                        c for c in cached_entry.get("deficiency_categories", []) if c in ALLOWED_CATEGORIES
                    ][:5]
                    or ["cGMP"],
                    remediation_urgency=cached_entry.get("remediation_urgency", "high"),
                    summary=str(cached_entry["summary"]),
                )
                extraction_mode = str(cached_entry.get("extraction_mode", "cached"))
            else:
                letter_text, parsed_city, parsed_state, cms_body = await _fetch_letter_detail(
                    http_sem, client, row.source_url
                )
                hq_city = parsed_city
                hq_state = parsed_state
                if not row.cms_case_number and cms_body:
                    row.cms_case_number = cms_body

                extraction_mode = "deterministic-regex"
                extraction: WarningLetterExtraction | None = None

                if genai_client is not None and letter_text and gemini_calls_used < max_gemini_calls:
                    async with gemini_sem:
                        gemini_calls_used += 1
                        for attempt in range(2):
                            try:
                                extraction = await asyncio.to_thread(
                                    _extract_with_gemini_sync, genai_client, row, letter_text
                                )
                                extraction_mode = DEFAULT_WARNING_MODEL
                                break
                            except Exception as exc:
                                if attempt == 0 and ("429" in str(exc) or "503" in str(exc)):
                                    await asyncio.sleep(1.5)
                                    continue
                                logger.debug("Gemini warning letter extract fallback (%s): %s", row.company_name, exc)
                                break

                if extraction is None:
                    extraction = extract_deterministic(row, letter_text)

                cache_record = {
                    "cfr_citations": extraction.cfr_citations,
                    "deficiency_categories": extraction.deficiency_categories,
                    "remediation_urgency": extraction.remediation_urgency,
                    "summary": extraction.summary,
                    "extraction_mode": extraction_mode,
                    "cms_case_number": row.cms_case_number,
                    "hq_city": hq_city,
                    "hq_state": hq_state,
                    "posted_date": row.posted_date,
                    "issue_date": row.issue_date,
                }
                for ck in _cache_keys(row):
                    disk_cache[ck] = cache_record
                cache_dirty = True

            cfr_preview = f" [{', '.join(extraction.cfr_citations[:3])}]" if extraction.cfr_citations else ""
            cms_tag = f"CMS {row.cms_case_number} · " if row.cms_case_number else ""
            title = _truncate(
                f"FDA Warning Letter ({row.center_code}): {cms_tag}{row.subject or row.company_name}{cfr_preview}",
                235,
            )

            # Deterministic payload hash uses immutable regulatory & extracted fields (excluding run timestamps)
            raw_payload = {
                "cms_case_number": row.cms_case_number,
                "source_url": row.source_url,
                "issuing_office": row.issuing_office,
                "center_code": row.center_code,
                "issue_date": row.issue_date,
                "posted_date": row.posted_date,
                "subject": row.subject,
                "cfr_citations": extraction.cfr_citations,
                "deficiency_categories": extraction.deficiency_categories,
                "remediation_urgency": extraction.remediation_urgency,
                "extraction_mode": extraction_mode,
                "text_sha256": hashlib.sha256(
                    f"{row.source_url}:{row.posted_date}:{','.join(extraction.cfr_citations)}".encode()
                ).hexdigest()[:16],
            }

            return SignalEventIn(
                company_name=row.company_name,
                domain=None,
                hq_city=hq_city,
                hq_state=hq_state,
                uei_or_ein=None,
                vertical="healthcare",
                source_system="fda_warning_letters",
                signal_type="fda_warning_letter",
                event_date=row.posted_date,
                title=title,
                summary=extraction.summary,
                source_url=row.source_url,
                raw_payload=raw_payload,
            )

        events = await asyncio.gather(*[_process_row(r) for r in rows])

    if cache_dirty:
        _save_disk_cache(cache_file, disk_cache)

    logger.info(
        "FDA Warning Letters processed %d signals (gemini_calls=%d, cfr_extracted=%d).",
        len(events),
        gemini_calls_used,
        sum(1 for e in events if e.raw_payload.get("cfr_citations")),
    )
    return list(events)


def fetch_fda_warning_letters(
    limit: int = 120,
    days_back: int = 365,
    incremental: bool = False,
    known_extractions: dict[str, dict[str, Any]] | None = None,
) -> list[SignalEventIn]:
    return asyncio.run(
        fetch_fda_warning_letters_async(
            limit=limit,
            days_back=days_back,
            incremental=incremental,
            known_extractions=known_extractions,
        )
    )
