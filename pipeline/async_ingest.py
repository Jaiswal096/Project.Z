from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import dns.asyncresolver
import dns.exception
import dns.resolver
from sqlalchemy import func, select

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

from connectors.clinicaltrials import fetch_clinical_trials
from connectors.fda_warning_letters import fetch_fda_warning_letters_async
from connectors.openfda import fetch_openfda_healthcare_signals
from connectors.renewals import fetch_renewal_and_displacement_signals_async
from connectors.tech_signals import (
    DEFAULT_TECH_DOMAINS,
    TRUST_CENTER_CNAMES,
    TXT_VENDOR_SIGNATURES,
    _extract_root_domain,
    _fetch_github_signals,
    _truncate,
)
from connectors.usaspending import fetch_usaspending_awards
from db import batch_upsert_companies_and_signals, get_session, init_db
from engine import run_engine
from models import CompanyORM, SignalEventIn, SignalEventORM
from resolver import EntityResolver, deduplicate_database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("async_ingest")

DEFAULT_HEALTHCARE_SOURCES = ("openfda", "clinicaltrials", "fda_warning_letters")
VALID_SOURCES = (
    "openfda",
    "clinicaltrials",
    "fda_warning_letters",
    "usaspending",
    "tech_signals",
    "renewals",
)


@dataclass
class AsyncSourceResult:
    source: str
    fetched: int = 0
    inserted: int = 0
    duplicates_skipped: int = 0
    errors: int = 0
    fetch_ms: float = 0.0


# ---------------------------------------------------------------------------
# Native Async DNS / Trust Center Fan-Out (Replaces Sequential Loop)
# ---------------------------------------------------------------------------

async def _resolve_txt_async(resolver: dns.asyncresolver.Resolver, name: str) -> list[str]:
    try:
        answers = await resolver.resolve(name, "TXT")
        records: list[str] = []
        for rdata in answers:
            joined = "".join(
                chunk.decode("utf-8", errors="ignore") if isinstance(chunk, bytes) else str(chunk)
                for chunk in rdata.strings
            )
            if joined:
                records.append(joined.strip())
        return sorted(set(records))
    except (dns.exception.DNSException, TimeoutError, OSError):
        return []


async def _resolve_mx_async(resolver: dns.asyncresolver.Resolver, domain: str) -> list[str]:
    try:
        answers = await resolver.resolve(domain, "MX")
        return sorted({str(r.exchange).rstrip(".").lower() for r in answers})
    except (dns.exception.DNSException, TimeoutError, OSError):
        return []


async def _probe_trust_center_async(
    resolver: dns.asyncresolver.Resolver,
    domain: str,
) -> tuple[str, str, str] | None:
    for prefix in ("trust", "security"):
        fqdn = f"{prefix}.{domain}"
        try:
            answers = await resolver.resolve(fqdn, "CNAME")
            for rdata in answers:
                target = str(rdata.target).rstrip(".").lower()
                for token, vendor_label in TRUST_CENTER_CNAMES:
                    if token in target:
                        return fqdn, target, vendor_label
        except (dns.exception.DNSException, TimeoutError, OSError) as exc:
            logger.debug("Trust-center lookup failed for %s: %s", fqdn, exc)
            continue
    return None


async def _inspect_domain_async(
    sem: asyncio.Semaphore,
    resolver: dns.asyncresolver.Resolver,
    company_name: str,
    domain: str,
    today_iso: str,
) -> list[SignalEventIn]:
    async with sem:
        txt_records, dmarc_records, mx_hosts, trust_match = await asyncio.gather(
            _resolve_txt_async(resolver, domain),
            _resolve_txt_async(resolver, f"_dmarc.{domain}"),
            _resolve_mx_async(resolver, domain),
            _probe_trust_center_async(resolver, domain),
        )

    events: list[SignalEventIn] = []
    detected_by_cat: dict[str, set[str]] = {
        "security_compliance": set(),
        "identity_sso": set(),
        "cloud_observability": set(),
    }

    for rec in txt_records:
        lower = rec.lower()
        for category, vendor, pattern in TXT_VENDOR_SIGNATURES:
            if pattern in lower:
                detected_by_cat[category].add(vendor)

    dmarc_policy = "missing"
    for rec in dmarc_records:
        m = re.search(r"p=(none|quarantine|reject)", rec.lower())
        if m:
            dmarc_policy = m.group(1)
            break

    mail_provider = "Custom/Other"
    mx_joined = " ".join(mx_hosts)
    if "google.com" in mx_joined or "googlemail.com" in mx_joined:
        mail_provider = "Google Workspace"
    elif "protection.outlook.com" in mx_joined:
        mail_provider = "Microsoft 365"
    elif "pphosted.com" in mx_joined:
        mail_provider = "Proofpoint Enterprise"
    elif "mimecast.com" in mx_joined:
        mail_provider = "Mimecast"

    sec_vendors = sorted(detected_by_cat["security_compliance"])
    id_vendors = sorted(detected_by_cat["identity_sso"])
    cloud_vendors = sorted(detected_by_cat["cloud_observability"])
    all_vendors = sorted(set(sec_vendors + id_vendors + cloud_vendors))

    if all_vendors or dmarc_policy in ("none", "missing"):
        if sec_vendors or id_vendors:
            signal_type = "dns_security_identity_stack"
            headline_stack = ", ".join((sec_vendors + id_vendors)[:4])
            title = _truncate(f"DNS Security & Identity Stack ({domain}): {headline_stack}", 240)
        else:
            signal_type = "dns_cloud_infra_footprint"
            headline_stack = ", ".join(cloud_vendors[:4]) if cloud_vendors else f"DMARC={dmarc_policy}"
            title = _truncate(f"DNS Cloud Footprint ({domain}): {headline_stack}", 240)

        summary_parts = [
            f"Live async DNS/TXT inspection of {domain} for {company_name} identified {len(all_vendors)} verified SaaS/infra integrations.",
            f"Security & Compliance: {', '.join(sec_vendors)}." if sec_vendors else "",
            f"Identity / SSO: {', '.join(id_vendors)}." if id_vendors else "",
            f"Cloud & DevTools: {', '.join(cloud_vendors)}." if cloud_vendors else "",
            f"Mail routing: {mail_provider}; DMARC policy: p={dmarc_policy}.",
            "Active DNS verification records confirm enterprise procurement, SSO rollout, or security modernization.",
        ]

        events.append(
            SignalEventIn(
                company_name=company_name,
                domain=domain,
                vertical="tech_infra",
                source_system="dns_txt_inspector",
                signal_type=signal_type,
                event_date=today_iso,
                title=title,
                summary=" ".join(p for p in summary_parts if p),
                source_url=f"https://dns.google/resolve?name={domain}&type=TXT",
                raw_payload={
                    "domain": domain,
                    "signal_type": signal_type,
                    "security_vendors": sec_vendors,
                    "identity_vendors": id_vendors,
                    "cloud_vendors": cloud_vendors,
                    "mail_provider": mail_provider,
                    "dmarc_policy": dmarc_policy,
                    "mx_hosts": mx_hosts[:5],
                },
            )
        )

    if trust_match is not None:
        fqdn, cname_target, vendor_label = trust_match
        events.append(
            SignalEventIn(
                company_name=company_name,
                domain=domain,
                vertical="tech_infra",
                source_system="dns_trust_center",
                signal_type="trust_center_live",
                event_date=today_iso,
                title=_truncate(f"Enterprise Trust Center Detected ({fqdn} -> {vendor_label})", 240),
                summary=(
                    f"{company_name} operates a live enterprise security portal at {fqdn} "
                    f"(CNAME -> {cname_target}, powered by {vendor_label}). "
                    "Active Trust Center infrastructure signals upmarket SOC 2 / ISO 27001 readiness."
                ),
                source_url=f"https://{fqdn}",
                raw_payload={
                    "domain": domain,
                    "trust_fqdn": fqdn,
                    "cname_target": cname_target,
                    "vendor_label": vendor_label,
                },
            )
        )

    return events


async def fetch_tech_signals_async(
    limit: int = 60,
    days_back: int = 90,
    extra_domains: list[str] | None = None,
    dns_concurrency: int = 25,
) -> list[SignalEventIn]:
    github_budget = max(10, limit // 2)
    github_events, discovered_domains = await asyncio.to_thread(
        _fetch_github_signals,
        github_budget,
        days_back,
    )

    domain_queue: list[tuple[str, str]] = []
    seen: set[str] = set()

    def _enqueue(name: str, dom: str) -> None:
        clean = _extract_root_domain(dom)
        if clean and clean not in seen:
            seen.add(clean)
            domain_queue.append((name, clean))

    for name, dom in discovered_domains:
        _enqueue(name, dom)
    for raw_dom in extra_domains or []:
        clean = _extract_root_domain(raw_dom)
        if clean:
            _enqueue(clean.split(".")[0].replace("-", " ").title(), clean)
    for name, dom in DEFAULT_TECH_DOMAINS:
        _enqueue(name, dom)

    resolver = dns.asyncresolver.Resolver(configure=True)
    resolver.timeout = 3.0
    resolver.lifetime = 5.0
    sem = asyncio.Semaphore(max(1, dns_concurrency))
    today_iso = date.today().isoformat()

    # Fan out all domain DNS/TXT/MX/Trust Center probes concurrently
    batches = await asyncio.gather(
        *[_inspect_domain_async(sem, resolver, name, dom, today_iso) for name, dom in domain_queue],
        return_exceptions=True,
    )

    dns_events: list[SignalEventIn] = []
    remaining_budget = max(0, limit - len(github_events))
    for batch in batches:
        if isinstance(batch, Exception):
            continue
        for ev in batch:
            dns_events.append(ev)
            if len(dns_events) >= remaining_budget:
                break
        if len(dns_events) >= remaining_budget:
            break

    return (github_events + dns_events)[:limit]


# ---------------------------------------------------------------------------
# Concurrent Top-Level Orchestrator
# ---------------------------------------------------------------------------

def _load_known_warning_letter_cache() -> dict[str, dict[str, Any]]:
    """Pre-load already parsed warning letters from DB so CI cron runs avoid re-billing Gemini."""
    known: dict[str, dict[str, Any]] = {}
    try:
        with get_session() as session:
            rows = session.execute(
                select(SignalEventORM.source_url, SignalEventORM.summary, SignalEventORM.raw_payload)
                .where(SignalEventORM.signal_type == "fda_warning_letter")
            ).all()
            for source_url, summary, raw_payload_str in rows:
                try:
                    payload = json.loads(raw_payload_str) if raw_payload_str else {}
                except ValueError:
                    payload = {}
                if not isinstance(payload, dict):
                    continue
                entry = {
                    "cfr_citations": payload.get("cfr_citations", []),
                    "deficiency_categories": payload.get("deficiency_categories", []),
                    "remediation_urgency": payload.get("remediation_urgency", "high"),
                    "summary": summary,
                    "extraction_mode": payload.get("extraction_mode", "cached"),
                    "cms_case_number": payload.get("cms_case_number"),
                    "posted_date": payload.get("posted_date"),
                    "issue_date": payload.get("issue_date"),
                }
                if source_url:
                    known[str(source_url)] = entry
                if payload.get("cms_case_number"):
                    known[f"cms:{payload['cms_case_number']}"] = entry
    except Exception as exc:  # noqa: BLE001
        logger.debug("Skipping pre-load of warning letter cache: %s", exc)
    return known


async def _fetch_source_concurrent(
    source: str,
    limit: int,
    days_back: int,
    min_award_usd: int,
    tech_domains: list[str],
    dns_concurrency: int,
    incremental: bool = False,
) -> tuple[str, list[SignalEventIn], float, str | None]:
    t0 = time.perf_counter()
    try:
        if source == "openfda":
            events = await asyncio.to_thread(
                fetch_openfda_healthcare_signals, limit, days_back, incremental
            )
        elif source == "clinicaltrials":
            events = await asyncio.to_thread(
                fetch_clinical_trials, limit, days_back, 5, incremental
            )
        elif source == "fda_warning_letters":
            wl_limit = min(limit, 35) if incremental else min(limit, 120)
            known = await asyncio.to_thread(_load_known_warning_letter_cache)
            events = await fetch_fda_warning_letters_async(
                limit=wl_limit,
                days_back=days_back,
                incremental=incremental,
                known_extractions=known,
            )
        elif source == "usaspending":
            events = await asyncio.to_thread(fetch_usaspending_awards, limit, days_back, min_award_usd)
        elif source == "tech_signals":
            events = await fetch_tech_signals_async(
                limit=limit,
                days_back=days_back,
                extra_domains=tech_domains,
                dns_concurrency=dns_concurrency,
            )
        elif source == "renewals":
            events = await fetch_renewal_and_displacement_signals_async(
                limit=limit,
                days_back=max(120, days_back),
                min_award_usd=min_award_usd,
            )
        else:
            raise ValueError(f"Unknown source: {source}")
        return source, events, (time.perf_counter() - t0) * 1000.0, None
    except Exception as exc:
        logger.exception("Async connector '%s' failed", source)
        return source, [], (time.perf_counter() - t0) * 1000.0, str(exc)


async def run_async_ingestion(
    sources: list[str],
    limit: int = 4500,
    days_back: int = 365,
    min_award_usd: int = 1_000_000,
    tech_domains: list[str] | None = None,
    dns_concurrency: int = 25,
    dry_run: bool = False,
    incremental: bool = False,
) -> dict[str, Any]:
    init_db()
    wall_t0 = time.perf_counter()

    # Phase A: Concurrent Network/API I/O
    fetched_bundles = await asyncio.gather(
        *[
            _fetch_source_concurrent(
                src,
                limit=limit,
                days_back=days_back,
                min_award_usd=min_award_usd,
                tech_domains=tech_domains or [],
                dns_concurrency=dns_concurrency,
                incremental=incremental,
            )
            for src in sources
        ]
    )

    # Phase B: Resolver + Batched psycopg Upserts (chunks of 500, ON CONFLICT DO UPDATE)
    results: list[AsyncSourceResult] = []
    db_t0 = time.perf_counter()

    if dry_run:
        for src, events, fetch_ms, err in fetched_bundles:
            results.append(
                AsyncSourceResult(
                    source=src,
                    fetched=len(events),
                    errors=1 if err else 0,
                    fetch_ms=round(fetch_ms, 1),
                )
            )
    else:
        for src, events, fetch_ms, err in fetched_bundles:
            batch_stats = batch_upsert_companies_and_signals(events, chunk_size=500, use_llm=False)
            results.append(
                AsyncSourceResult(
                    source=src,
                    fetched=len(events),
                    inserted=batch_stats["inserted"],
                    duplicates_skipped=batch_stats["duplicates_skipped"],
                    errors=1 if err else 0,
                    fetch_ms=round(fetch_ms, 1),
                )
            )

    db_ms = (time.perf_counter() - db_t0) * 1000.0
    wall_ms = (time.perf_counter() - wall_t0) * 1000.0
    sum_sequential_ms = sum(r.fetch_ms for r in results)
    speedup = (sum_sequential_ms / wall_ms) if wall_ms > 0 else 1.0

    return {
        "wall_ms": round(wall_ms, 1),
        "db_commit_ms": round(db_ms, 1),
        "estimated_sequential_ms": round(sum_sequential_ms, 1),
        "concurrency_speedup": round(speedup, 2),
        "sources": [r.__dict__ for r in results],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="High-concurrency async ingestion pipeline.")
    parser.add_argument(
        "--sources",
        default="healthcare",
        help="Comma-separated sources, 'healthcare' (default), or 'all'.",
    )
    parser.add_argument("--limit", type=int, default=4500)
    parser.add_argument("--days-back", type=int, default=365)
    parser.add_argument("--min-award-usd", type=int, default=1_000_000)
    parser.add_argument("--tech-domains", default="")
    parser.add_argument("--dns-concurrency", type=int, default=25)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--incremental",
        action="store_true",
        help="Fast incremental mode for scheduled daily cron syncs.",
    )
    parser.add_argument(
        "--full-refresh",
        action="store_true",
        help="After async ingest, run Entity Resolution dedupe + Buying-Window synthesis.",
    )
    args = parser.parse_args()

    raw_src = args.sources.strip().lower()
    if raw_src in ("healthcare", "default"):
        sources = list(DEFAULT_HEALTHCARE_SOURCES)
    elif raw_src == "all":
        sources = list(VALID_SOURCES)
    else:
        sources = [s.strip().lower() for s in raw_src.split(",") if s.strip()]
    invalid = [s for s in sources if s not in VALID_SOURCES]
    if invalid:
        raise SystemExit(f"Invalid sources: {invalid}")

    tech_domains = [d.strip() for d in args.tech_domains.split(",") if d.strip()]

    summary = asyncio.run(
        run_async_ingestion(
            sources=sources,
            limit=args.limit,
            days_back=args.days_back,
            min_award_usd=args.min_award_usd,
            tech_domains=tech_domains,
            dns_concurrency=args.dns_concurrency,
            dry_run=args.dry_run,
            incremental=args.incremental,
        )
    )

    print("\n=== Phase 6 Async Ingestion Benchmark ===")
    print(f"{'Source':<16} {'Fetched':>8} {'Inserted':>9} {'Dupes':>7} {'Fetch ms':>10}")
    print("-" * 56)
    for row in summary["sources"]:
        print(
            f"{row['source']:<16} {row['fetched']:>8} {row['inserted']:>9} "
            f"{row['duplicates_skipped']:>7} {row['fetch_ms']:>9.0f}ms"
        )
    print("-" * 56)
    print(
        f"Wall Time: {summary['wall_ms']:.0f}ms | DB Commit: {summary['db_commit_ms']:.0f}ms | "
        f"vs. Sequential: {summary['estimated_sequential_ms']:.0f}ms ({summary['concurrency_speedup']:.2f}x faster)"
    )

    if args.full_refresh and not args.dry_run:
        dedupe_merges = 0
        if "SQLITE" in os.getenv("DATABASE_URL", "sqlite").upper() or not os.getenv("DATABASE_URL"):
            with get_session() as session:
                dedupe_merges = deduplicate_database(session, EntityResolver(use_llm=False), dry_run=False).merges_applied
        engine_stats = run_engine(mode="auto", lookback_days=max(365, args.days_back), max_companies=5000)
        print(
            f"Full Refresh -> Merged: {dedupe_merges} | "
            f"New Windows: {engine_stats.windows_created} | Unchanged: {engine_stats.skipped_unchanged}"
        )

    with get_session() as session:
        c_cnt = session.scalar(select(func.count(CompanyORM.id))) or 0
        s_cnt = session.scalar(select(func.count(SignalEventORM.id))) or 0
    print(f"DB Inventory -> Companies: {c_cnt} | Signal Events: {s_cnt}\n")


if __name__ == "__main__":
    main()
