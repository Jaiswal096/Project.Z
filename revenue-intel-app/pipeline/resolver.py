from __future__ import annotations

import argparse
import logging
import os
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, Field
from rapidfuzz import fuzz
from sqlalchemy import select, update
from sqlalchemy.orm import Session

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from db import get_session, init_db
from models import (
    BuyingWindowORM,
    CompanyAliasORM,
    CompanyORM,
    CrmDealORM,
    SignalEventORM,
    utc_now_str,
)

logger = logging.getLogger("resolver")

AUTO_MERGE_THRESHOLD = 0.92
AMBIGUOUS_LOW_THRESHOLD = 0.76
DEFAULT_GEMINI_MODEL = os.getenv("GEMINI_RESOLVER_MODEL", "gemini-2.5-flash")

# Trailing legal entity suffixes stripped iteratively during canonicalization
LEGAL_SUFFIXES: tuple[str, ...] = (
    "incorporated",
    "corporation",
    "limited",
    "company",
    "pllc",
    "corp",
    "inc",
    "llc",
    "llp",
    "ltd",
    "plc",
    "gmbh",
    "sarl",
    "lp",
    "co",
    "pc",
    "ag",
    "sa",
    "bv",
    "nv",
)

# Corporate wrapper & geographic tokens removed ONLY for secondary core-token comparison
CORPORATE_MODIFIERS: set[str] = {
    "usa",
    "us",
    "america",
    "americas",
    "north",
    "global",
    "international",
    "holdings",
    "holding",
    "group",
    "enterprises",
    "enterprise",
    "partners",
    "worldwide",
    "division",
}

# Standard B2B / federal registry abbreviations expanded before fuzzy scoring
ABBREVIATION_MAP: dict[str, str] = {
    "mfg": "manufacturing",
    "sys": "systems",
    "tech": "technologies",
    "techs": "technologies",
    "svcs": "services",
    "svc": "service",
    "intl": "international",
    "labs": "laboratories",
    "lab": "laboratory",
    "eng": "engineering",
    "engr": "engineering",
    "const": "construction",
    "ind": "industrial",
    "sol": "solutions",
    "mgmt": "management",
    "natl": "national",
    "pharma": "pharmaceuticals",
    "pharm": "pharmaceuticals",
    "assoc": "associates",
    "assn": "association",
    "equip": "equipment",
    "comm": "communications",
    "diag": "diagnostics",
    "surg": "surgical",
}

# High-collision generic brand prefixes that must never merge on a single shared word
GENERIC_PREFIXES: set[str] = {
    "apex",
    "summit",
    "united",
    "national",
    "american",
    "first",
    "pacific",
    "atlantic",
    "beacon",
    "vertex",
    "catalyst",
    "vanguard",
    "meridian",
    "horizon",
    "atlas",
    "nova",
    "alpha",
    "beta",
    "prime",
    "global",
    "advanced",
    "precision",
    "general",
    "standard",
    "integrated",
    "modern",
    "sentinel",
}

# Mutually exclusive industry qualifier clusters (if A has one and B has a different one -> penalize)
SECTOR_QUALIFIERS: dict[str, str] = {
    "therapeutics": "biopharma",
    "pharmaceuticals": "biopharma",
    "biotech": "biopharma",
    "diagnostics": "diagnostics",
    "surgical": "med_device",
    "devices": "med_device",
    "device": "med_device",
    "dental": "dental",
    "care": "provider",
    "hospital": "provider",
    "clinic": "provider",
    "construction": "construction",
    "contractors": "construction",
    "logistics": "logistics",
    "freight": "logistics",
    "transit": "transit",
    "energy": "energy",
    "defense": "defense",
    "robotics": "robotics",
    "security": "security",
    "cloud": "cloud",
    "supply": "distribution",
    "capital": "finance",
    "financial": "finance",
}

DIRECTIONAL_ANTONYM_PAIRS: tuple[tuple[str, str], ...] = (
    ("north", "south"),
    ("east", "west"),
    ("pacific", "atlantic"),
    ("northern", "southern"),
    ("eastern", "western"),
    ("northeast", "southwest"),
    ("northwest", "southeast"),
)

IGNORED_FREE_DOMAINS: set[str] = {
    "gmail.com",
    "yahoo.com",
    "outlook.com",
    "hotmail.com",
    "github.com",
    "linkedin.com",
}


# ---------------------------------------------------------------------------
# Data Contracts
# ---------------------------------------------------------------------------


class EntityCandidate(BaseModel):
    id: str | None = None
    name: str = Field(min_length=1)
    vertical: str = "healthcare"
    domain: str | None = None
    uei_or_ein: str | None = None
    hq_city: str | None = None
    hq_state: str | None = None
    address: str | None = None
    source_system: str | None = None


class EntityMatchVerdict(BaseModel):
    """Strict structured JSON schema enforced on Gemini Tier-3 tie-breaker calls."""

    is_same_entity: bool
    confidence: float = Field(ge=0.0, le=1.0)
    relationship: Literal["same_company", "subsidiary_or_division", "different_company"]
    reason: str = Field(min_length=5, max_length=400)


class ResolutionResult(BaseModel):
    is_match: bool
    tier: Literal["tier1_exact", "tier2_fuzzy", "tier3_llm", "rejected"]
    score: float = Field(ge=0.0, le=1.0)
    confidence: float = Field(ge=0.0, le=1.0)
    relationship: Literal["same_company", "subsidiary_or_division", "different_company"]
    reason: str
    needs_review: bool = False


LLMJudgeFn = Callable[[EntityCandidate, EntityCandidate, float], EntityMatchVerdict]


# ---------------------------------------------------------------------------
# Normalization & Blocking Utilities
# ---------------------------------------------------------------------------


def normalize_domain(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().lower()
    if not val:
        return None
    if not val.startswith(("http://", "https://")):
        val = f"https://{val}"
    try:
        host = (urlparse(val).hostname or "").lower().strip(".")
    except ValueError:
        return None
    host = host.removeprefix("www.")
    if not host or "." not in host or host in IGNORED_FREE_DOMAINS:
        return None
    return host


def normalize_uei(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = re.sub(r"[^A-Za-z0-9]", "", raw).upper()
    return cleaned if len(cleaned) >= 6 else None


def canonicalize_name(name: str) -> str:
    """
    Normalizes legal entity names for high-recall, low-false-positive matching:
      - Removes parenthetical geographic/acquisition tags like '(U.S.)' or '(USA)'
      - Preserves contractions/names like O'Brien -> obrien (strips apostrophes)
      - Replaces '&' with 'and', punctuation/hyphens with spaces
      - Expands common B2B/federal abbreviations (Mfg, Eng, Const, Labs, Sys)
      - Iteratively strips trailing legal suffixes (Inc, LLC, Corp, Ltd, Co)
    """
    text = name.lower().strip()
    # Strip trailing parenthetical country/descriptor tags like "(u.s.)", "(usa)", "(us)"
    text = re.sub(r"\(\s*(u\.?s\.?a?\.?|north america|na|global)\s*\)", " ", text)
    # Remove apostrophes before tokenization so O'Brien == OBrien
    text = text.replace("'", "").replace("\u2019", "")
    # Normalize ampersand and dots inside abbreviations
    text = text.replace("&", " and ")
    text = re.sub(r"[^a-z0-9\s]", " ", text)

    raw_tokens = [tok for tok in text.split() if tok]

    # Iteratively strip trailing legal suffixes before abbreviation expansion
    while len(raw_tokens) > 1 and raw_tokens[-1] in LEGAL_SUFFIXES:
        raw_tokens.pop()

    # Expand standard corporate abbreviations
    expanded = [ABBREVIATION_MAP.get(tok, tok) for tok in raw_tokens]

    # Strip any trailing legal suffix exposed after expansion
    while len(expanded) > 1 and expanded[-1] in LEGAL_SUFFIXES:
        expanded.pop()

    return " ".join(expanded)


def extract_core_tokens(canonical: str) -> list[str]:
    tokens = canonical.split()
    filtered = [t for t in tokens if t not in CORPORATE_MODIFIERS and t != "and"]
    return filtered if filtered else tokens


def compute_blocking_keys(candidate: EntityCandidate) -> set[str]:
    """Generates blocking keys so DB resolution avoids O(N^2) scans."""
    keys: set[str] = set()
    vert = candidate.vertical.lower().strip()

    dom = normalize_domain(candidate.domain)
    if dom:
        keys.add(f"dom:{dom}")

    uei = normalize_uei(candidate.uei_or_ein)
    if uei:
        keys.add(f"uei:{uei}")

    canon = canonicalize_name(candidate.name)
    tokens = canon.split()
    if tokens:
        first = tokens[0]
        keys.add(f"{vert}:tok:{first}")
        if len(first) >= 3:
            keys.add(f"{vert}:pfx:{first[:3]}")
        # Also block on compact first 4 chars (catches LockheedMartin vs Lockheed Martin)
        compact = "".join(tokens)
        if len(compact) >= 4:
            keys.add(f"{vert}:cmp:{compact[:4]}")
        # Acronym key (catches GDIT <-> General Dynamics Information Technology)
        if len(tokens) >= 2:
            acro = "".join(t[0] for t in tokens if t)
            if len(acro) >= 2:
                keys.add(f"{vert}:acr:{acro}")
        if len(tokens) == 1 and 2 <= len(first) <= 6:
            keys.add(f"{vert}:acr:{first}")

    if candidate.hq_state:
        st = candidate.hq_state.strip().upper()
        if st:
            keys.add(f"{vert}:st:{st}")

    return keys


def _detect_acronym_match(tokens_a: list[str], tokens_b: list[str]) -> bool:
    """
    Detects full acronyms (GDIT <-> General Dynamics Information Technology)
    and leading-prefix acronyms (GE HealthCare <-> General Electric HealthCare).
    """
    for short_toks, long_toks in ((tokens_a, tokens_b), (tokens_b, tokens_a)):
        if len(long_toks) < 2 or not short_toks:
            continue
        # Full acronym: single short token of 3-6 letters equals initials of long_toks
        if len(short_toks) == 1 and 3 <= len(short_toks[0]) <= 6:
            initials_all = "".join(t[0] for t in long_toks)
            core_long = extract_core_tokens(" ".join(long_toks))
            initials_core = "".join(t[0] for t in core_long)
            if short_toks[0] in (initials_all, initials_core):
                return True
        # Prefix acronym: first token (2-4 letters) matches initials of first N tokens of long_toks,
        # and at least one trailing substantive token overlaps (e.g., GE HealthCare)
        if len(short_toks) >= 2 and 2 <= len(short_toks[0]) <= 4:
            prefix = short_toks[0]
            k = len(prefix)
            if len(long_toks) > k and "".join(t[0] for t in long_toks[:k]) == prefix:
                rest_short = set(short_toks[1:]) - {"and", "technologies", "inc"}
                rest_long = set(long_toks[k:]) - {"and", "technologies", "inc"}
                if rest_short and rest_short.intersection(rest_long):
                    return True
    return False


def _has_sector_conflict(tokens_a: set[str], tokens_b: set[str]) -> bool:
    cats_a = {SECTOR_QUALIFIERS[t] for t in tokens_a if t in SECTOR_QUALIFIERS}
    cats_b = {SECTOR_QUALIFIERS[t] for t in tokens_b if t in SECTOR_QUALIFIERS}
    if not cats_a or not cats_b:
        return False
    return cats_a.isdisjoint(cats_b)


def _has_directional_conflict(tokens_a: set[str], tokens_b: set[str]) -> bool:
    for left, right in DIRECTIONAL_ANTONYM_PAIRS:
        if (left in tokens_a and right in tokens_b) or (right in tokens_a and left in tokens_b):
            return True
    return False


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


# ---------------------------------------------------------------------------
# Core 3-Tier Entity Resolver
# ---------------------------------------------------------------------------


class EntityResolver:
    def __init__(
        self,
        use_llm: bool = True,
        gemini_model: str = DEFAULT_GEMINI_MODEL,
        llm_judge: LLMJudgeFn | None = None,
    ) -> None:
        self.use_llm = use_llm
        self.gemini_model = gemini_model
        self._custom_judge = llm_judge
        self._genai_client = None

    def _get_genai_client(self):
        if self._genai_client is not None:
            return self._genai_client
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key or api_key == "REPLACE_WITH_YOUR_KEY":
            return None
        from google import genai  # Lazy import keeps offline tests fast

        self._genai_client = genai.Client(api_key=api_key)
        return self._genai_client

    def _call_gemini_tiebreaker(
        self,
        a: EntityCandidate,
        b: EntityCandidate,
        fuzzy_score: float,
    ) -> EntityMatchVerdict | None:
        if self._custom_judge is not None:
            return self._custom_judge(a, b, fuzzy_score)

        client = self._get_genai_client()
        if client is None:
            return None

        from google.genai import types

        prompt = (
            "You are a strict B2B entity resolution adjudicator for public government and corporate records.\n"
            "Decide whether Entity A and Entity B refer to the SAME commercial company (including relocated "
            "facilities, DBA trade names, acronyms, or obvious typos) or DIFFERENT legal companies.\n"
            "Be conservative: distinct companies sharing a common word (e.g., Vanta vs Manta, Beacon Therapeutics "
            "vs Beacon Diagnostics) MUST return is_same_entity=false.\n\n"
            f"Entity A: {a.model_dump_json()}\n"
            f"Entity B: {b.model_dump_json()}\n"
            f"Tier-2 lexical similarity score: {fuzzy_score:.3f}\n"
        )

        try:
            response = client.models.generate_content(
                model=self.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                    response_schema=EntityMatchVerdict,
                ),
            )
            if getattr(response, "parsed", None) is not None:
                parsed = response.parsed
                if isinstance(parsed, EntityMatchVerdict):
                    return parsed
                return EntityMatchVerdict.model_validate(parsed)
            if response.text:
                return EntityMatchVerdict.model_validate_json(_strip_json_fences(response.text))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Tier-3 Gemini tie-breaker failed (%s vs %s): %s", a.name, b.name, exc)
        return None

    def resolve_pair(self, a: EntityCandidate, b: EntityCandidate) -> ResolutionResult:
        # ------------------------------------------------------------------
        # TIER 1: Deterministic Exact Identifiers (Confidence = 1.0)
        # ------------------------------------------------------------------
        dom_a = normalize_domain(a.domain)
        dom_b = normalize_domain(b.domain)
        if dom_a and dom_b:
            if dom_a == dom_b:
                return ResolutionResult(
                    is_match=True,
                    tier="tier1_exact",
                    score=1.0,
                    confidence=1.0,
                    relationship="same_company",
                    reason=f"Exact root domain match ({dom_a}).",
                )
            # Hard Precision Guard: conflicting verified root domains never auto-merge
            return ResolutionResult(
                is_match=False,
                tier="rejected",
                score=0.35,
                confidence=0.95,
                relationship="different_company",
                reason=f"Conflicting root domains ({dom_a} vs {dom_b}).",
            )

        uei_a = normalize_uei(a.uei_or_ein)
        uei_b = normalize_uei(b.uei_or_ein)
        if uei_a and uei_b and uei_a == uei_b:
            return ResolutionResult(
                is_match=True,
                tier="tier1_exact",
                score=1.0,
                confidence=1.0,
                relationship="same_company",
                reason=f"Exact federal UEI/EIN match ({uei_a}).",
            )

        norm_a = canonicalize_name(a.name)
        norm_b = canonicalize_name(b.name)
        if not norm_a or not norm_b:
            return ResolutionResult(
                is_match=False,
                tier="rejected",
                score=0.0,
                confidence=1.0,
                relationship="different_company",
                reason="Empty canonical entity name.",
            )

        if norm_a == norm_b:
            return ResolutionResult(
                is_match=True,
                tier="tier1_exact",
                score=1.0,
                confidence=0.99,
                relationship="same_company",
                reason=f"Exact canonical legal name match ('{norm_a}').",
            )

        # ------------------------------------------------------------------
        # TIER 2: Multi-Metric Fuzzy Scorer + Hard Precision Guards
        # ------------------------------------------------------------------
        tokens_a = norm_a.split()
        tokens_b = norm_b.split()
        set_a = set(tokens_a)
        set_b = set(tokens_b)
        core_a = extract_core_tokens(norm_a)
        core_b = extract_core_tokens(norm_b)

        state_match = bool(
            a.hq_state
            and b.hq_state
            and a.hq_state.strip().upper() == b.hq_state.strip().upper()
        )
        city_match = bool(
            a.hq_city and b.hq_city and a.hq_city.strip().lower() == b.hq_city.strip().lower()
        )
        loc_bonus = (0.03 if state_match else 0.0) + (0.02 if city_match else 0.0)

        sector_conflict = _has_sector_conflict(set_a, set_b)
        directional_conflict = _has_directional_conflict(set_a, set_b)

        # Special high-precision Tier-2 structural matches (when zero conflicts exist)
        compact_a = "".join(tokens_a)
        compact_b = "".join(tokens_b)
        core_joined_a = " ".join(core_a)
        core_joined_b = " ".join(core_b)

        score: float
        reason_detail: str

        if (
            not sector_conflict
            and not directional_conflict
            and compact_a == compact_b
            and len(compact_a) >= 6
        ):
            # Compound spacing variation (e.g., "LockheedMartin" vs "Lockheed Martin", "PostHog" vs "Post Hog")
            score = min(0.98, 0.95 + loc_bonus)
            reason_detail = f"Exact compound-collapsed match ('{compact_a}')."
        elif (
            not sector_conflict
            and not directional_conflict
            and core_joined_a == core_joined_b
            and (
                len(core_a) >= 2
                or (
                    len(core_a) == 1
                    and core_a[0] not in GENERIC_PREFIXES
                    and len(core_a[0]) >= 5
                )
            )
        ):
            # Identical core brand after removing corporate/country wrappers (e.g., "Skanska USA Civil" vs "Skanska Civil")
            score = min(0.98, 0.95 + loc_bonus)
            reason_detail = (
                f"Exact core-token match ('{core_joined_a}') after corporate modifier stripping."
            )
        elif (
            not sector_conflict
            and not directional_conflict
            and len(tokens_a) >= 2
            and sorted(tokens_a) == sorted(tokens_b)
        ):
            # Transposed word order in filings (e.g., "Diagnostics Quest" vs "Quest Diagnostics")
            score = min(0.97, 0.93 + loc_bonus)
            reason_detail = f"Exact transposed token-bag match ('{norm_a}' <-> '{norm_b}')."
        elif (
            _detect_acronym_match(tokens_a, tokens_b)
            and not sector_conflict
            and not directional_conflict
        ):
            # Acronym candidate -> always route into Tier 3 ambiguous band for contextual verification
            score = 0.85
            reason_detail = f"Acronym match candidate ('{norm_a}' <-> '{norm_b}')."
        else:
            tsort = fuzz.token_sort_ratio(norm_a, norm_b) / 100.0
            ratio = fuzz.ratio(norm_a, norm_b) / 100.0
            tset = fuzz.token_set_ratio(norm_a, norm_b) / 100.0
            score = (0.50 * tsort) + (0.30 * ratio) + (0.20 * tset) + loc_bonus
            reason_detail = (
                f"Blended fuzzy score (tsort={tsort:.2f}, ratio={ratio:.2f}, tset={tset:.2f})."
            )

            # Guard 1: Single-word generic subset collision (e.g., "Summit" vs "Summit Surgical Robotics")
            shared = set_a.intersection(set_b) - {"and"}
            non_shared = set_a.symmetric_difference(set_b) - CORPORATE_MODIFIERS - {"and"}
            if len(shared) == 1 and non_shared:
                only_word = next(iter(shared))
                if only_word in GENERIC_PREFIXES or len(only_word) <= 6:
                    score = min(score, 0.65)
                    reason_detail += f" Capped due to generic single-word overlap ('{only_word}')."

            # Guard 2: Short single-token distinct brands (e.g., "Vanta" vs "Manta") never auto-merge
            if (
                len(tokens_a) == 1
                and len(tokens_b) == 1
                and min(len(norm_a), len(norm_b)) <= 6
                and norm_a != norm_b
            ):
                score = min(score, 0.84)
                reason_detail += " Capped for short single-token lexical difference."

            # Guard 3: Conflicting industry qualifiers (e.g., Therapeutics vs Diagnostics)
            if sector_conflict:
                score = max(0.0, score - 0.28)
                reason_detail += " Penalized for conflicting sector qualifiers."

            # Guard 4: Directional geographic antonyms (e.g., Pacific vs Atlantic, North vs South)
            if directional_conflict:
                score = max(0.0, score - 0.30)
                reason_detail += " Penalized for directional geographic conflict."

            # Guard 5: Different explicit UEIs penalize fuzzy matches
            if uei_a and uei_b and uei_a != uei_b:
                score = max(0.0, score - 0.20)
                reason_detail += " Penalized for differing federal UEIs."

            score = min(0.99, max(0.0, score))

        if score >= AUTO_MERGE_THRESHOLD:
            return ResolutionResult(
                is_match=True,
                tier="tier2_fuzzy",
                score=round(score, 4),
                confidence=round(score, 4),
                relationship="same_company",
                reason=reason_detail,
            )

        if score < AMBIGUOUS_LOW_THRESHOLD:
            return ResolutionResult(
                is_match=False,
                tier="rejected",
                score=round(score, 4),
                confidence=round(1.0 - score, 4),
                relationship="different_company",
                reason=reason_detail,
            )

        # ------------------------------------------------------------------
        # TIER 3: Ambiguous Band [0.76, 0.92) -> Gemini Structured Tie-Breaker
        # ------------------------------------------------------------------
        if self.use_llm:
            verdict = self._call_gemini_tiebreaker(a, b, score)
            if verdict is not None:
                return ResolutionResult(
                    is_match=verdict.is_same_entity,
                    tier="tier3_llm",
                    score=round(score, 4),
                    confidence=round(verdict.confidence, 4),
                    relationship=verdict.relationship,
                    reason=f"Gemini tie-breaker: {verdict.reason}",
                    needs_review=False,
                )

        # Conservative offline fallback: never silently auto-merge ambiguous pairs (protects precision)
        return ResolutionResult(
            is_match=False,
            tier="rejected",
            score=round(score, 4),
            confidence=round(score, 4),
            relationship="different_company",
            reason=f"Ambiguous pair ({score:.2f}) requires Tier-3 LLM review. {reason_detail}",
            needs_review=True,
        )

    def find_best_db_match(
        self,
        session: Session,
        candidate: EntityCandidate,
    ) -> tuple[CompanyORM | None, ResolutionResult | None]:
        """
        Resolves an incoming candidate against existing companies in SQLite/Postgres
        using blocked indexing to avoid full-table pairwise scans.
        """
        dom = normalize_domain(candidate.domain)
        if dom:
            hit = session.scalar(select(CompanyORM).where(CompanyORM.domain == dom))
            if hit is not None:
                res = self.resolve_pair(candidate, company_to_candidate(hit))
                if res.is_match:
                    return hit, res

        uei = normalize_uei(candidate.uei_or_ein)
        if uei:
            hit = session.scalar(select(CompanyORM).where(CompanyORM.uei_or_ein == uei))
            if hit is not None:
                res = self.resolve_pair(candidate, company_to_candidate(hit))
                if res.is_match:
                    return hit, res

        cand_keys = compute_blocking_keys(candidate)
        pool = session.scalars(
            select(CompanyORM).where(CompanyORM.vertical == candidate.vertical)
        ).all()

        best_company: CompanyORM | None = None
        best_result: ResolutionResult | None = None

        for existing in pool:
            if candidate.id and existing.id == candidate.id:
                continue
            existing_cand = company_to_candidate(existing)
            if cand_keys.isdisjoint(compute_blocking_keys(existing_cand)):
                continue
            res = self.resolve_pair(candidate, existing_cand)
            if res.is_match and (best_result is None or res.score > best_result.score):
                best_company = existing
                best_result = res
                if res.tier == "tier1_exact":
                    break

        return best_company, best_result


def company_to_candidate(c: CompanyORM) -> EntityCandidate:
    return EntityCandidate(
        id=c.id,
        name=c.canonical_name,
        vertical=c.vertical,
        domain=c.domain,
        uei_or_ein=c.uei_or_ein,
        hq_city=c.hq_city,
        hq_state=c.hq_state,
    )


# ---------------------------------------------------------------------------
# Safe Database Merge & Deduplication Runner
# ---------------------------------------------------------------------------


def merge_companies(
    session: Session,
    keep_id: str,
    drop_id: str,
    confidence: float,
    source_system: str = "entity_resolver",
) -> None:
    """
    Reparents all signals, aliases, buying windows, and CRM deals from drop_id
    onto keep_id while preserving audit history and enriching missing metadata.
    """
    if keep_id == drop_id:
        return

    keep = session.get(CompanyORM, keep_id)
    drop = session.get(CompanyORM, drop_id)
    if keep is None or drop is None:
        raise ValueError(f"Cannot merge missing company IDs: keep={keep_id}, drop={drop_id}")

    # Enrich missing fields on canonical survivor
    if not keep.domain and drop.domain:
        drop_dom = drop.domain
        drop.domain = None  # Avoid UNIQUE constraint violation before delete
        session.flush()
        keep.domain = drop_dom
    if not keep.uei_or_ein and drop.uei_or_ein:
        keep.uei_or_ein = drop.uei_or_ein
    if not keep.hq_city and drop.hq_city:
        keep.hq_city = drop.hq_city
    if not keep.hq_state and drop.hq_state:
        keep.hq_state = drop.hq_state
    keep.updated_at = utc_now_str()

    # Reparent dependent tables cleanly
    session.execute(
        update(SignalEventORM).where(SignalEventORM.company_id == drop_id).values(company_id=keep_id)
    )
    session.execute(
        update(CompanyAliasORM)
        .where(CompanyAliasORM.company_id == drop_id)
        .values(company_id=keep_id)
    )
    session.execute(
        update(BuyingWindowORM)
        .where(BuyingWindowORM.company_id == drop_id)
        .values(company_id=keep_id)
    )
    session.execute(
        update(CrmDealORM)
        .where(CrmDealORM.matched_company_id == drop_id)
        .values(matched_company_id=keep_id)
    )

    # Record dropped canonical name as an explicit resolved alias
    session.add(
        CompanyAliasORM(
            company_id=keep_id,
            raw_name=drop.canonical_name,
            raw_address=f"{drop.hq_city or ''}, {drop.hq_state or ''}".strip(", ") or None,
            source_system=source_system,
            match_confidence=confidence,
        )
    )

    session.delete(drop)
    session.flush()


@dataclass
class DedupeReport:
    companies_scanned: int = 0
    candidate_pairs_compared: int = 0
    merges_found: int = 0
    merges_applied: int = 0
    review_queue_count: int = 0
    merged_pairs: list[tuple[str, str, str, float]] = field(default_factory=list)


def deduplicate_database(
    session: Session,
    resolver: EntityResolver,
    dry_run: bool = True,
) -> DedupeReport:
    """
    Runs blocked pairwise entity resolution across all companies currently in
    data/local.db and merges duplicates (preferring the company with richer metadata).
    """
    companies = list(
        session.scalars(select(CompanyORM).order_by(CompanyORM.created_at.asc())).all()
    )
    report = DedupeReport(companies_scanned=len(companies))

    # Build inverted blocking index
    blocks: dict[str, list[int]] = {}
    candidates = [company_to_candidate(c) for c in companies]
    for idx, cand in enumerate(candidates):
        for key in compute_blocking_keys(cand):
            blocks.setdefault(key, []).append(idx)

    seen_pairs: set[tuple[int, int]] = set()
    dropped_ids: set[str] = set()

    for idxs in blocks.values():
        if len(idxs) < 2:
            continue
        for i_pos in range(len(idxs)):
            for j_pos in range(i_pos + 1, len(idxs)):
                i, j = sorted((idxs[i_pos], idxs[j_pos]))
                if (i, j) in seen_pairs:
                    continue
                seen_pairs.add((i, j))

                comp_a = companies[i]
                comp_b = companies[j]
                if comp_a.id in dropped_ids or comp_b.id in dropped_ids:
                    continue
                if comp_a.vertical != comp_b.vertical:
                    continue

                report.candidate_pairs_compared += 1
                res = resolver.resolve_pair(candidates[i], candidates[j])
                if res.needs_review:
                    report.review_queue_count += 1
                if not res.is_match:
                    continue

                # Prefer keeping the entity with domain/UEI or longer canonical name
                score_a = (
                    (2 if comp_a.domain else 0)
                    + (2 if comp_a.uei_or_ein else 0)
                    + len(comp_a.canonical_name) / 100
                )
                score_b = (
                    (2 if comp_b.domain else 0)
                    + (2 if comp_b.uei_or_ein else 0)
                    + len(comp_b.canonical_name) / 100
                )
                keep, drop = (comp_a, comp_b) if score_a >= score_b else (comp_b, comp_a)

                report.merges_found += 1
                report.merged_pairs.append(
                    (keep.canonical_name, drop.canonical_name, res.tier, res.score)
                )
                dropped_ids.add(drop.id)

                if not dry_run:
                    merge_companies(
                        session,
                        keep_id=keep.id,
                        drop_id=drop.id,
                        confidence=res.confidence,
                        source_system=f"resolver:{res.tier}",
                    )
                    report.merges_applied += 1

    return report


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


def main() -> None:
    _load_dotenv_local()
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-7s | %(message)s",
        datefmt="%H:%M:%S",
    )
    parser = argparse.ArgumentParser(
        description="Run 3-tier Entity Resolution deduplication on local.db / Supabase."
    )
    parser.add_argument(
        "--apply", action="store_true", help="Commit merges to DB (default is --dry-run)."
    )
    parser.add_argument(
        "--no-llm", action="store_true", help="Disable Tier-3 Gemini tie-breaker calls."
    )
    args = parser.parse_args()

    init_db()
    resolver = EntityResolver(use_llm=not args.no_llm)
    dry_run = not args.apply

    with get_session() as session:
        report = deduplicate_database(session, resolver=resolver, dry_run=dry_run)

    mode = "DRY RUN" if dry_run else "APPLIED"
    print(f"\n=== Entity Resolution Deduplication ({mode}) ===")
    print(f"Companies scanned   : {report.companies_scanned}")
    print(f"Blocked pairs tested: {report.candidate_pairs_compared}")
    print(f"Duplicate merges    : {report.merges_found} (applied: {report.merges_applied})")
    print(f"Queued for review   : {report.review_queue_count}")
    for keep_name, drop_name, tier, score in report.merged_pairs[:25]:
        print(f"  [{tier:<11} {score:.2f}] KEEP '{keep_name}'  <--  DROP '{drop_name}'")
    print()


if __name__ == "__main__":
    main()
