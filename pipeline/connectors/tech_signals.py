from __future__ import annotations

import logging
import os
import re
import time
from datetime import date, timedelta
from typing import Any
from urllib.parse import urlparse

import dns.exception
import dns.resolver
import httpx

from models import SignalEventIn

logger = logging.getLogger(__name__)

GITHUB_SEARCH_REPOS_URL = "https://api.github.com/search/repositories"
GITHUB_ORG_URL = "https://api.github.com/orgs/{login}"
DEFAULT_HEADERS = {
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "RevenueIntelEngine/0.1 (public-record-pipeline)",
}

# Fallback watchlist of real B2B tech companies if GitHub org profiles omit domains
# or unauthenticated GitHub rate limits are hit during local dev.
DEFAULT_TECH_DOMAINS: tuple[tuple[str, str], ...] = (
    ("Linear", "linear.app"),
    ("Vercel", "vercel.com"),
    ("Supabase", "supabase.com"),
    ("PostHog", "posthog.com"),
    ("Retool", "retool.com"),
    ("Vanta", "vanta.com"),
    ("Drata", "drata.com"),
    ("Ramp", "ramp.com"),
    ("Brex", "brex.com"),
    ("Modal", "modal.com"),
    ("Resend", "resend.com"),
    ("Clerk", "clerk.com"),
    ("Attio", "attio.com"),
    ("Clay", "clay.com"),
    ("Cohere", "cohere.com"),
)

IGNORED_BLOG_HOSTS = {
    "github.com",
    "twitter.com",
    "x.com",
    "linkedin.com",
    "youtube.com",
    "medium.com",
    "substack.com",
    "discord.gg",
    "discord.com",
    "t.me",
    "instagram.com",
    "facebook.com",
}

# High-signal GitHub queries targeting B2B infrastructure, security, and platform adoption
GITHUB_INFRA_QUERIES: tuple[tuple[str, str, str], ...] = (
    (
        "github_iac_adoption",
        "terraform OR kubernetes OR helm in:name,description,topics",
        "Infrastructure-as-Code & Kubernetes orchestration activity",
    ),
    (
        "github_security_compliance",
        "soc2 OR opentelemetry OR devsecops OR sbom in:name,description,topics",
        "Security, compliance automation, or observability instrumentation",
    ),
    (
        "github_ai_agent_infra",
        "mcp-server OR llm-gateway OR vector-db in:name,description,topics",
        "Production AI/MCP agent infrastructure rollout",
    ),
)

# Deterministic TXT / SPF / verification record vendor signatures
TXT_VENDOR_SIGNATURES: tuple[tuple[str, str, str], ...] = (
    # (category, vendor_name, substring_pattern_lowercase)
    ("security_compliance", "Vanta", "vanta"),
    ("security_compliance", "Drata", "drata"),
    ("security_compliance", "OneTrust", "onetrust"),
    ("security_compliance", "HackerOne", "hackerone"),
    ("security_compliance", "Wiz", "wiz-"),
    ("security_compliance", "CrowdStrike", "crowdstrike"),
    ("security_compliance", "Snyk", "snyk"),
    ("security_compliance", "KnowBe4", "knowbe4"),
    ("identity_sso", "Okta", "okta"),
    ("identity_sso", "WorkOS", "workos"),
    ("identity_sso", "Auth0", "auth0"),
    ("identity_sso", "Microsoft Entra / 365", "ms=ms"),
    ("identity_sso", "Atlassian", "atlassian-domain-verification="),
    ("identity_sso", "1Password", "1password"),
    ("cloud_observability", "Datadog", "datadog"),
    ("cloud_observability", "Cloudflare", "cloudflare"),
    ("cloud_observability", "AWS", "amazonses"),
    ("cloud_observability", "Vercel", "vercel"),
    ("cloud_observability", "Fastly", "fastly"),
    ("cloud_observability", "Snowflake", "snowflake"),
    ("cloud_observability", "Postman", "postman-domain-verification"),
    ("cloud_observability", "Stripe", "stripe-verification="),
    ("cloud_observability", "HubSpot", "hubspot"),
    ("cloud_observability", "Notion", "notion"),
    ("cloud_observability", "Miro", "miro-verification="),
    ("cloud_observability", "Figma", "figma-domain-verification="),
    ("cloud_observability", "Linear", "linear-domain-verification="),
    ("cloud_observability", "OpenAI", "openai-domain-verification="),
    ("cloud_observability", "Anthropic", "anthropic-domain-verification="),
)

TRUST_CENTER_CNAMES: tuple[tuple[str, str], ...] = (
    ("vanta", "Vanta Trust Center"),
    ("drata", "Drata Trust Center"),
    ("safebase", "SafeBase Trust Center"),
    ("conveyor", "Conveyor Trust Center"),
    ("hypercomply", "HyperComply Trust Center"),
    ("whistic", "Whistic Trust Center"),
    ("secureframe", "Secureframe Trust Center"),
    ("trustshare", "TrustShare Portal"),
)


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(text.split()).strip()
    return cleaned if len(cleaned) <= max_len else f"{cleaned[: max_len - 3].rstrip()}..."


def _extract_root_domain(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    candidate = raw_url.strip()
    if not candidate:
        return None
    if not candidate.startswith(("http://", "https://")):
        candidate = f"https://{candidate}"
    try:
        host = (urlparse(candidate).hostname or "").lower().strip(".")
    except ValueError:
        return None
    host = host.removeprefix("www.")
    if not host or "." not in host or host in IGNORED_BLOG_HOSTS:
        return None
    if any(host.endswith(f".{blocked}") for blocked in IGNORED_BLOG_HOSTS):
        return None
    return host


def _parse_city_state(location: str | None) -> tuple[str | None, str | None]:
    if not location:
        return None, None
    parts = [p.strip() for p in location.split(",") if p.strip()]
    if len(parts) >= 2 and len(parts[1]) <= 20:
        return parts[0], parts[1]
    return (parts[0], None) if parts else (None, None)


def _build_github_headers() -> dict[str, str]:
    headers = dict(DEFAULT_HEADERS)
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _github_get(
    client: httpx.Client, url: str, params: dict[str, Any] | None = None
) -> httpx.Response | None:
    for attempt in range(3):
        try:
            resp = client.get(url, params=params)
            remaining = resp.headers.get("X-RateLimit-Remaining")
            if resp.status_code in (403, 429) and remaining == "0":
                logger.warning(
                    "GitHub API rate limit exhausted (set GITHUB_TOKEN in .env.local for 5,000 req/hr)."
                )
                return None
            if resp.status_code in (429, 500, 502, 503, 504):
                wait_s = 2 ** (attempt + 1)
                logger.warning("GitHub HTTP %s; retrying in %ds...", resp.status_code, wait_s)
                time.sleep(wait_s)
                continue
            if resp.status_code == 404:
                return None
            resp.raise_for_status()
            return resp
        except httpx.HTTPError as exc:
            if attempt == 2:
                logger.error("GitHub request failed (%s): %s", url, exc)
                return None
            time.sleep(2 ** (attempt + 1))
    return None


def _fetch_github_signals(
    max_events: int,
    days_back: int,
) -> tuple[list[SignalEventIn], list[tuple[str, str]]]:
    """
    Searches recently active Organization repositories for infrastructure,
    security, and AI-platform adoption. Returns (signal_events, discovered_org_domains).
    """
    cutoff = (date.today() - timedelta(days=max(7, days_back))).isoformat()
    per_query = max(5, min(25, (max_events // len(GITHUB_INFRA_QUERIES)) + 4))
    has_token = bool(os.getenv("GITHUB_TOKEN", "").strip())

    events: list[SignalEventIn] = []
    discovered_domains: list[tuple[str, str]] = []
    seen_repos: set[str] = set()
    org_cache: dict[str, dict[str, Any] | None] = {}
    org_fetches = 0
    max_org_fetches = 40 if has_token else 15  # Preserve unauthenticated core quota

    with httpx.Client(timeout=25.0, headers=_build_github_headers()) as client:
        for signal_type, query_terms, category_desc in GITHUB_INFRA_QUERIES:
            if len(events) >= max_events:
                break

            q = f"{query_terms} pushed:>={cutoff} stars:>=25 fork:false archived:false"
            resp = _github_get(
                client,
                GITHUB_SEARCH_REPOS_URL,
                params={"q": q, "sort": "updated", "order": "desc", "per_page": per_query},
            )
            if resp is None:
                break

            items = resp.json().get("items") or []
            for repo in items:
                if len(events) >= max_events:
                    break

                owner = repo.get("owner") or {}
                if owner.get("type") != "Organization":
                    continue

                full_name = str(repo.get("full_name") or "").strip()
                html_url = str(repo.get("html_url") or "").strip()
                pushed_raw = str(repo.get("pushed_at") or repo.get("updated_at") or "")
                event_date = pushed_raw[:10]
                if (
                    not full_name
                    or full_name in seen_repos
                    or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", event_date)
                ):
                    continue
                seen_repos.add(full_name)

                login = str(owner.get("login") or "").strip()
                if not login:
                    continue

                if login not in org_cache:
                    if org_fetches < max_org_fetches:
                        org_resp = _github_get(client, GITHUB_ORG_URL.format(login=login))
                        org_cache[login] = org_resp.json() if org_resp is not None else None
                        org_fetches += 1
                    else:
                        org_cache[login] = None

                org_meta = org_cache.get(login) or {}
                company_name = str(org_meta.get("name") or login).strip()
                if len(company_name) < 2:
                    continue

                domain = _extract_root_domain(org_meta.get("blog"))
                city, state = _parse_city_state(org_meta.get("location"))
                repo_name = str(repo.get("name") or full_name)
                repo_desc = str(repo.get("description") or "").strip()
                language = str(repo.get("language") or "").strip()
                topics = sorted(str(t) for t in (repo.get("topics") or [])[:8])

                if domain:
                    discovered_domains.append((company_name, domain))

                title = _truncate(f"GitHub Org Infra Signal: {company_name} updated {repo_name}", 240)
                summary_parts = [
                    f"{company_name} ({login}) pushed active updates to organization repository '{full_name}' on {event_date} ({category_desc}).",
                    f"Description: {_truncate(repo_desc, 180)}." if repo_desc else "",
                    f"Primary language: {language}." if language else "",
                    f"Topics: {', '.join(topics)}." if topics else "",
                    "Active public engineering investment in cloud/security tooling signals an open infrastructure evaluation window.",
                ]
                summary = " ".join(p for p in summary_parts if p)

                # Exclude volatile star/fork counts so re-runs deduplicate cleanly on same push date
                stable_payload = {
                    "full_name": full_name,
                    "org_login": login,
                    "pushed_date": event_date,
                    "signal_type": signal_type,
                    "language": language,
                    "topics": topics,
                    "html_url": html_url,
                }

                events.append(
                    SignalEventIn(
                        company_name=company_name,
                        domain=domain,
                        hq_city=city,
                        hq_state=state,
                        vertical="tech_infra",
                        source_system="github_infra_api",
                        signal_type=signal_type,
                        event_date=event_date,
                        title=title,
                        summary=summary,
                        source_url=html_url,
                        raw_payload=stable_payload,
                    )
                )

            time.sleep(0.6 if has_token else 1.5)

    logger.info(
        "GitHub connector fetched %d organization infra signals (%d domains extracted).",
        len(events),
        len(discovered_domains),
    )
    return events, discovered_domains


def _make_dns_resolver() -> dns.resolver.Resolver:
    resolver = dns.resolver.Resolver(configure=True)
    resolver.timeout = 3.0
    resolver.lifetime = 5.0
    return resolver


def _query_txt_records(resolver: dns.resolver.Resolver, name: str) -> list[str]:
    try:
        answers = resolver.resolve(name, "TXT")
        records: list[str] = []
        for rdata in answers:
            joined = "".join(
                chunk.decode("utf-8", errors="ignore") if isinstance(chunk, bytes) else str(chunk)
                for chunk in rdata.strings
            )
            if joined:
                records.append(joined.strip())
        return sorted(set(records))
    except (
        dns.resolver.NXDOMAIN,
        dns.resolver.NoAnswer,
        dns.resolver.NoNameservers,
        dns.exception.Timeout,
    ):
        return []
    except Exception:  # noqa: BLE001
        return []


def _query_mx_hosts(resolver: dns.resolver.Resolver, domain: str) -> list[str]:
    try:
        answers = resolver.resolve(domain, "MX")
        return sorted({str(r.exchange).rstrip(".").lower() for r in answers})
    except (
        dns.resolver.NXDOMAIN,
        dns.resolver.NoAnswer,
        dns.resolver.NoNameservers,
        dns.exception.Timeout,
    ):
        return []
    except Exception:  # noqa: BLE001
        return []


def _probe_trust_center(resolver: dns.resolver.Resolver, domain: str) -> tuple[str, str, str] | None:
    """
    Probes trust.<domain> and security.<domain> CNAME targets to detect
    active SOC 2 / ISO 27001 Trust Centers (Vanta, Drata, SafeBase, etc.).
    """
    for prefix in ("trust", "security"):
        fqdn = f"{prefix}.{domain}"
        try:
            answers = resolver.resolve(fqdn, "CNAME")
            for rdata in answers:
                target = str(rdata.target).rstrip(".").lower()
                for token, vendor_label in TRUST_CENTER_CNAMES:
                    if token in target:
                        return fqdn, target, vendor_label
        except (
            dns.resolver.NXDOMAIN,
            dns.resolver.NoAnswer,
            dns.resolver.NoNameservers,
            dns.exception.Timeout,
        ):
            continue
        except Exception as exc:  # noqa: BLE001
            logger.debug("Trust center lookup skipped for %s: %s", fqdn, exc)
            continue
    return None


def _inspect_domain_dns(
    resolver: dns.resolver.Resolver,
    company_name: str,
    domain: str,
    today_iso: str,
) -> list[SignalEventIn]:
    txt_records = _query_txt_records(resolver, domain)
    dmarc_records = _query_txt_records(resolver, f"_dmarc.{domain}")
    mx_hosts = _query_mx_hosts(resolver, domain)
    trust_match = _probe_trust_center(resolver, domain)

    events: list[SignalEventIn] = []

    # 1. Detect cloud, identity, and security/compliance vendor footprints from TXT records
    detected_by_cat: dict[str, set[str]] = {
        "security_compliance": set(),
        "identity_sso": set(),
        "cloud_observability": set(),
    }
    matched_evidence: list[str] = []

    for rec in txt_records:
        lower = rec.lower()
        for category, vendor, pattern in TXT_VENDOR_SIGNATURES:
            if pattern in lower:
                detected_by_cat[category].add(vendor)
                matched_evidence.append(f"{vendor}: {rec[:60]}")

    # Detect email security / DMARC posture (missing or monitoring-only p=none is a security signal)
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
            headline_stack = (
                ", ".join(cloud_vendors[:4]) if cloud_vendors else f"DMARC={dmarc_policy}"
            )
            title = _truncate(f"DNS Cloud Footprint ({domain}): {headline_stack}", 240)

        summary_parts = [
            f"Live DNS/TXT inspection of {domain} for {company_name} identified {len(all_vendors)} verified enterprise SaaS/infra integrations.",
            f"Security & Compliance: {', '.join(sec_vendors)}." if sec_vendors else "",
            f"Identity / SSO: {', '.join(id_vendors)}." if id_vendors else "",
            f"Cloud & DevTools: {', '.join(cloud_vendors)}." if cloud_vendors else "",
            f"Mail routing: {mail_provider}; DMARC policy: p={dmarc_policy}.",
            "Active DNS verification records confirm enterprise procurement, SSO rollout, or security posture modernization.",
        ]
        summary = " ".join(p for p in summary_parts if p)

        # Deterministic payload (no timestamp) -> deduplicates until vendor stack or DMARC changes
        stable_payload = {
            "domain": domain,
            "signal_type": signal_type,
            "security_vendors": sec_vendors,
            "identity_vendors": id_vendors,
            "cloud_vendors": cloud_vendors,
            "mail_provider": mail_provider,
            "dmarc_policy": dmarc_policy,
            "mx_hosts": mx_hosts[:5],
        }

        events.append(
            SignalEventIn(
                company_name=company_name,
                domain=domain,
                vertical="tech_infra",
                source_system="dns_txt_inspector",
                signal_type=signal_type,
                event_date=today_iso,
                title=title,
                summary=summary,
                source_url=f"https://dns.google/resolve?name={domain}&type=TXT",
                raw_payload=stable_payload,
            )
        )

    # 2. Separate high-intent signal if an enterprise Trust Center CNAME is live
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
                title=_truncate(
                    f"Enterprise Trust Center Detected ({fqdn} -> {vendor_label})", 240
                ),
                summary=(
                    f"{company_name} operates a live enterprise security portal at {fqdn} "
                    f"(CNAME -> {cname_target}, powered by {vendor_label}). "
                    "Active Trust Center infrastructure signals upmarket SOC 2 / ISO 27001 enterprise sales readiness "
                    "and ongoing DevSecOps, pen-testing, and cloud security spend."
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


def fetch_tech_signals(
    limit: int = 60,
    days_back: int = 90,
    extra_domains: list[str] | None = None,
) -> list[SignalEventIn]:
    """
    Collects real Tech Infrastructure buying signals by combining:
      1. GitHub Organization infrastructure/security/AI repo activity.
      2. Live DNS TXT/MX/DMARC and Trust Center CNAME inspection on discovered
         org domains plus curated/CLI target domains.
    Optional env var: GITHUB_TOKEN (raises GitHub API limit from 60 to 5,000 req/hr).
    """
    github_budget = max(10, limit // 2)
    github_events, discovered_domains = _fetch_github_signals(
        max_events=github_budget, days_back=days_back
    )

    # Build deduplicated domain queue: GitHub-discovered first (creates multi-signal accounts), then CLI & defaults
    domain_queue: list[tuple[str, str]] = []
    seen_domains: set[str] = set()

    def _enqueue(name: str, dom: str) -> None:
        clean_dom = _extract_root_domain(dom)
        if clean_dom and clean_dom not in seen_domains:
            seen_domains.add(clean_dom)
            domain_queue.append((name, clean_dom))

    for name, dom in discovered_domains:
        _enqueue(name, dom)

    for raw_dom in extra_domains or []:
        clean_dom = _extract_root_domain(raw_dom)
        if clean_dom:
            inferred_name = clean_dom.split(".")[0].replace("-", " ").title()
            _enqueue(inferred_name, clean_dom)

    for name, dom in DEFAULT_TECH_DOMAINS:
        _enqueue(name, dom)

    resolver = _make_dns_resolver()
    today_iso = date.today().isoformat()
    dns_events: list[SignalEventIn] = []
    remaining_budget = max(0, limit - len(github_events))

    for company_name, domain in domain_queue:
        if len(dns_events) >= remaining_budget:
            break
        inspected = _inspect_domain_dns(resolver, company_name, domain, today_iso)
        for ev in inspected:
            dns_events.append(ev)
            if len(dns_events) >= remaining_budget:
                break

    total_events = (github_events + dns_events)[:limit]
    logger.info(
        "Tech signals complete: %d GitHub events + %d DNS/Trust Center events = %d total.",
        len(github_events),
        len(dns_events),
        len(total_events),
    )
    return total_events
