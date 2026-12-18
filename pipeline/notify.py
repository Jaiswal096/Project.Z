from __future__ import annotations

import argparse
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import socket
import sys
import uuid
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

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
        clean_k = key.strip()
        clean_v = value.strip().strip('"').strip("'")
        if clean_k and clean_k not in os.environ and clean_v != "REPLACE_WITH_YOUR_KEY":
            os.environ[clean_k] = clean_v


_load_dotenv_local()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("notify")

APP_BASE_URL = (
    os.getenv("NEXT_PUBLIC_APP_URL", "https://project-z-eight.vercel.app").strip().rstrip("/")
    or "https://project-z-eight.vercel.app"
)
if APP_BASE_URL.startswith("http://localhost"):
    APP_BASE_URL = "https://project-z-eight.vercel.app"

CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")

SIGNAL_TYPE_LABELS: dict[str, str] = {
    "fda_warning_letter": "FDA Warning Letter",
    "fda_warning_letter_displacement": "FDA Warning Alert",
    "fda_510k_clearance": "FDA 510(k)",
    "fda_de_novo_grant": "FDA De Novo",
    "fda_pma_approval": "FDA PMA",
    "fda_recall_displacement": "FDA Recall",
    "fda_cgmp_enforcement_displacement": "FDA CGMP Action",
    "clinical_trial_phase3": "Phase 3 Trial",
    "clinical_trial_phase2": "Phase 2 Trial",
    "federal_contract_award": "Federal Award",
}

US_STATE_NAME_TO_CODE: dict[str, str] = {
    "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA",
    "colorado": "CO", "connecticut": "CT", "delaware": "DE", "florida": "FL", "georgia": "GA",
    "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA",
    "kansas": "KS", "kentucky": "KY", "louisiana": "LA", "maine": "ME", "maryland": "MD",
    "massachusetts": "MA", "michigan": "MI", "minnesota": "MN", "mississippi": "MS",
    "missouri": "MO", "montana": "MT", "nebraska": "NE", "nevada": "NV", "new hampshire": "NH",
    "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
    "north dakota": "ND", "ohio": "OH", "oklahoma": "OK", "oregon": "OR", "pennsylvania": "PA",
    "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", "tennessee": "TN",
    "texas": "TX", "utah": "UT", "vermont": "VT", "virginia": "VA", "washington": "WA",
    "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY", "district of columbia": "DC",
}


def _utc_now_str() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S")


def _normalize_state_code(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = raw.strip()
    if len(cleaned) == 2 and cleaned.isalpha():
        return cleaned.upper()
    return US_STATE_NAME_TO_CODE.get(cleaned.lower(), cleaned.upper())


def _is_blocked_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str.split("%")[0].strip("[]"))
    except ValueError:
        return True
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return True
    if isinstance(ip, ipaddress.IPv4Address) and ip in CGNAT_NET:
        return True
    return False


def validate_safe_webhook_url(raw_url: str) -> tuple[bool, str]:
    """Strict SSRF validator: HTTPS-only, blocks localhost & all private/link-local IPs."""
    candidate = (raw_url or "").strip()
    if not candidate or len(candidate) > 500:
        return False, "Missing or oversized URL."
    parsed = urlparse(candidate)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        return False, "Only HTTPS webhook URLs are permitted."
    if parsed.username or parsed.password:
        return False, "Embedded URL credentials are forbidden."

    host = parsed.hostname.lower().strip("[]")
    if (
        host in ("localhost", "localhost.localdomain")
        or host.endswith(".local")
        or host.endswith(".internal")
        or host.endswith(".localhost")
    ):
        return False, f"Blocked local/internal host '{host}'."

    try:
        addr_infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except OSError:
        return False, f"DNS resolution failed for '{host}'."

    if not addr_infos:
        return False, f"No DNS records resolved for '{host}'."
    for info in addr_infos:
        resolved_ip = info[4][0]
        if _is_blocked_ip(str(resolved_ip)):
            return False, f"Blocked private/reserved IP target ({resolved_ip})."

    return True, candidate


def _format_signal_label(sig_type: str) -> str:
    if sig_type in SIGNAL_TYPE_LABELS:
        return SIGNAL_TYPE_LABELS[sig_type]
    return " ".join(w.capitalize() for w in sig_type.split("_"))


def _extract_cfr_or_nct(signal: dict[str, Any]) -> str:
    raw_payload = signal.get("raw_payload")
    payload: dict[str, Any] = {}
    if isinstance(raw_payload, dict):
        payload = raw_payload
    elif isinstance(raw_payload, str) and raw_payload.strip():
        try:
            loaded = json.loads(raw_payload)
            if isinstance(loaded, dict):
                payload = loaded
        except ValueError:
            payload = {}

    cfrs = payload.get("cfr_citations")
    if isinstance(cfrs, list) and cfrs:
        return ", ".join(str(c) for c in cfrs[:2])
    if payload.get("nct_id"):
        return str(payload["nct_id"])
    if payload.get("k_number"):
        return str(payload["k_number"])
    if payload.get("pma_number"):
        return str(payload["pma_number"])
    if payload.get("cms_case_number"):
        return f"CMS {payload['cms_case_number']}"

    url = str(signal.get("source_url") or "")
    m_nct = re.search(r"(NCT\d{8})", url, re.IGNORECASE)
    if m_nct:
        return m_nct.group(1).upper()
    return "Public Record"


def _is_slack_webhook(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host == "hooks.slack.com" or host.endswith(".hooks.slack.com")


def _sign_hmac(raw_body: bytes, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def build_slack_block_kit(
    company: dict[str, Any],
    window: dict[str, Any],
    recent_signals: list[dict[str, Any]],
) -> dict[str, Any]:
    latest = recent_signals[0] if recent_signals else {}
    sig_label = _format_signal_label(str(latest.get("signal_type") or "buying_signal"))
    conf_pct = round(float(window.get("confidence_score") or 0) * 100)
    event_date = str(latest.get("event_date") or window.get("window_open_date") or "")[:10]
    ref_id = _extract_cfr_or_nct(latest) if latest else "Verified Signal"
    dossier_url = f"{APP_BASE_URL}/dashboard/prospects/{company['id']}"
    why_now = str(window.get("why_now") or "High-intent commercial trigger detected.")[:450]
    header_text = f"SignalLedger Alert · {company['canonical_name']}"[:145]

    return {
        "text": f"{header_text} ({conf_pct}% conf · {sig_label})",
        "blocks": [
            {
                "type": "header",
                "text": {"type": "plain_text", "text": header_text, "emoji": False},
            },
            {
                "type": "section",
                "fields": [
                    {"type": "mrkdwn", "text": f"*Signal Type*\n{sig_label}"},
                    {"type": "mrkdwn", "text": f"*Confidence Score*\n{conf_pct}%"},
                    {"type": "mrkdwn", "text": f"*Event Date*\n{event_date or 'Recent'}"},
                    {"type": "mrkdwn", "text": f"*CFR / NCT ID*\n`{ref_id}`"},
                ],
            },
            {
                "type": "section",
                "text": {"type": "mrkdwn", "text": f"*Why Now*\n{why_now}"},
            },
            {
                "type": "actions",
                "elements": [
                    {
                        "type": "button",
                        "text": {"type": "plain_text", "text": "Open Account Dossier"},
                        "url": dossier_url,
                        "style": "primary",
                    }
                ],
            },
        ],
    }


def build_signed_webhook_json(
    watcher: dict[str, Any],
    company: dict[str, Any],
    window: dict[str, Any],
    recent_signals: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "event": "buying_window.opened",
        "watcher_id": watcher["id"],
        "workspace_id": watcher["workspace_id"],
        "company": {
            "id": company["id"],
            "canonical_name": company["canonical_name"],
            "domain": company.get("domain"),
            "hq_city": company.get("hq_city"),
            "hq_state": company.get("hq_state"),
            "dossier_url": f"{APP_BASE_URL}/dashboard/prospects/{company['id']}",
        },
        "window": {
            "id": window["id"],
            "status": window["status"],
            "confidence_score": float(window["confidence_score"]),
            "window_open_date": window["window_open_date"],
            "window_close_date": window["window_close_date"],
            "why_now": window["why_now"],
        },
        "recent_signals": [
            {
                "id": s["id"],
                "signal_type": s["signal_type"],
                "event_date": s["event_date"],
                "identifier": _extract_cfr_or_nct(s),
                "title": s["title"],
                "source_url": s["source_url"],
            }
            for s in recent_signals[:5]
        ],
    }


def _evaluate_matches_in_memory(
    spec: dict[str, Any],
    open_windows: list[dict[str, Any]],
    companies_by_id: dict[str, dict[str, Any]],
    signals_by_company: dict[str, list[dict[str, Any]]],
    delivered_window_ids: set[str],
    limit: int = 5,
) -> list[tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]]:
    verticals = set(spec.get("verticals") or ["healthcare"])
    statuses = set(spec.get("statuses") or ["open", "closing"])
    min_conf = float(spec.get("minConfidence") or 0.7)
    min_sigs = max(1, int(spec.get("minSignalCount") or 1))
    max_days = int(spec.get("maxDaysSinceLatestSignal") or 180)
    allowed_states = {_normalize_state_code(s) for s in (spec.get("states") or []) if s}
    allowed_types = {str(s).strip().lower() for s in (spec.get("signalTypes") or []) if s}
    keywords = [str(k).strip().lower() for k in (spec.get("keywords") or []) if k]

    today = date.today()
    matches: list[tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]] = []

    for win in open_windows:
        if win["id"] in delivered_window_ids:
            continue
        if win["status"] not in statuses or float(win["confidence_score"]) < min_conf:
            continue
        comp = companies_by_id.get(win["company_id"])
        if not comp or comp.get("vertical") not in verticals:
            continue

        if allowed_states:
            st = _normalize_state_code(comp.get("hq_state"))
            if not st or st not in allowed_states:
                continue

        sigs = signals_by_company.get(comp["id"], [])
        if len(sigs) < min_sigs:
            continue

        latest_date = str(sigs[0].get("event_date") or "")[:10]
        if latest_date and max_days > 0:
            try:
                if (today - date.fromisoformat(latest_date)).days > max_days:
                    continue
            except ValueError:
                pass

        if allowed_types and not any(str(s["signal_type"]).lower() in allowed_types for s in sigs):
            continue

        if keywords:
            hay = " ".join(
                [str(comp.get("canonical_name") or ""), str(comp.get("domain") or ""), str(win.get("why_now") or "")]
                + [f"{s.get('title', '')} {s.get('summary', '')}" for s in sigs]
            ).lower()
            if not any(kw in hay for kw in keywords):
                continue

        matches.append((comp, win, sigs[:5]))
        if len(matches) >= limit:
            break

    return matches


class _BackendStore:
    """Supports direct psycopg on Linux/CI and Supabase PostgREST on local Windows."""

    def __init__(self) -> None:
        self.pg_conn = None
        self.rest_client: httpx.Client | None = None
        self.rest_url = ""

        db_url = os.getenv("DATABASE_URL", "").strip()
        if db_url.startswith("postgres"):
            try:
                import psycopg

                if db_url.startswith("postgresql+psycopg://"):
                    db_url = "postgresql://" + db_url.removeprefix("postgresql+psycopg://")
                connect_kwargs: dict[str, Any] = {}
                if ":6543/" in db_url:
                    connect_kwargs["prepare_threshold"] = None
                self.pg_conn = psycopg.connect(db_url, **connect_kwargs)
                return
            except Exception as exc:
                logger.debug("psycopg unavailable (%s); checking Supabase REST API.", exc)

        sb_url = (os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL") or "").strip().rstrip("/")
        sb_key = (os.getenv("SUPABASE_SECRET_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
        if sb_url and sb_key:
            self.rest_url = f"{sb_url}/rest/v1"
            self.rest_client = httpx.Client(
                headers={"apikey": sb_key, "Authorization": f"Bearer {sb_key}"},
                timeout=30.0,
            )
            return

        raise RuntimeError(
            "Configure DATABASE_URL (Postgres) or SUPABASE_URL + SUPABASE_SECRET_KEY to run notify.py."
        )

    def _rest_get_all(self, table: str, select_cols: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        assert self.rest_client is not None
        rows: list[dict[str, Any]] = []
        offset = 0
        page_size = 1000
        while True:
            q = {"select": select_cols, **(params or {})}
            resp = self.rest_client.get(
                f"{self.rest_url}/{table}",
                params=q,
                headers={"Range": f"{offset}-{offset + page_size - 1}"},
            )
            resp.raise_for_status()
            batch = resp.json()
            if not batch:
                break
            rows.extend(batch)
            if len(batch) < page_size:
                break
            offset += page_size
        return rows

    def load_snapshot(self) -> tuple[
        list[dict[str, Any]],
        list[dict[str, Any]],
        dict[str, dict[str, Any]],
        dict[str, list[dict[str, Any]]],
        dict[str, set[str]],
    ]:
        if self.pg_conn is not None:
            with self.pg_conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, workspace_id, name, compiled_spec_json, delivery_channel, delivery_target
                    FROM public.watcher_rules
                    WHERE is_active = 1
                      AND COALESCE(TRIM(delivery_target), '') <> ''
                    ORDER BY created_at DESC
                    """
                )
                watchers = [
                    {
                        "id": r[0],
                        "workspace_id": r[1],
                        "name": r[2],
                        "compiled_spec_json": r[3],
                        "delivery_channel": r[4],
                        "delivery_target": r[5],
                    }
                    for r in cur.fetchall()
                ]
                cur.execute("SELECT watcher_id, window_id FROM public.watcher_deliveries")
                delivered_by_watcher: dict[str, set[str]] = {}
                for wid, win_id in cur.fetchall():
                    delivered_by_watcher.setdefault(str(wid), set()).add(str(win_id))

                cur.execute(
                    """
                    SELECT w.id, w.company_id, w.status, w.window_open_date, w.window_close_date,
                           w.why_now, w.confidence_score
                    FROM public.buying_windows w
                    JOIN public.companies c ON c.id = w.company_id
                    WHERE w.status IN ('open', 'closing')
                    ORDER BY w.confidence_score DESC, w.updated_at DESC
                    LIMIT 1200
                    """
                )
                open_windows = [
                    {
                        "id": r[0],
                        "company_id": r[1],
                        "status": r[2],
                        "window_open_date": r[3],
                        "window_close_date": r[4],
                        "why_now": r[5],
                        "confidence_score": float(r[6]),
                    }
                    for r in cur.fetchall()
                ]

                comp_ids = list({w["company_id"] for w in open_windows})
                companies_by_id: dict[str, dict[str, Any]] = {}
                signals_by_company: dict[str, list[dict[str, Any]]] = {}
                if comp_ids:
                    cur.execute(
                        "SELECT id, canonical_name, domain, vertical, hq_city, hq_state FROM public.companies WHERE id = ANY(%s)",
                        (comp_ids,),
                    )
                    for r in cur.fetchall():
                        companies_by_id[str(r[0])] = {
                            "id": r[0],
                            "canonical_name": r[1],
                            "domain": r[2],
                            "vertical": r[3],
                            "hq_city": r[4],
                            "hq_state": r[5],
                        }
                    cur.execute(
                        """
                        SELECT id, company_id, signal_type, event_date, title, summary, source_url, raw_payload
                        FROM public.signal_events
                        WHERE company_id = ANY(%s)
                        ORDER BY event_date DESC
                        """,
                        (comp_ids,),
                    )
                    for r in cur.fetchall():
                        signals_by_company.setdefault(str(r[1]), []).append(
                            {
                                "id": r[0],
                                "company_id": r[1],
                                "signal_type": r[2],
                                "event_date": r[3],
                                "title": r[4],
                                "summary": r[5],
                                "source_url": r[6],
                                "raw_payload": r[7],
                            }
                        )
            return watchers, open_windows, companies_by_id, signals_by_company, delivered_by_watcher

        # Supabase REST fallback
        all_watchers = self._rest_get_all(
            "watcher_rules",
            "id,workspace_id,name,compiled_spec_json,delivery_channel,delivery_target,is_active",
            {"is_active": "eq.1"},
        )
        watchers = [w for w in all_watchers if str(w.get("delivery_target") or "").strip()]
        if not watchers:
            return [], [], {}, {}, {}
        deliveries = self._rest_get_all("watcher_deliveries", "watcher_id,window_id")
        delivered_by_watcher = {}
        for row in deliveries:
            delivered_by_watcher.setdefault(str(row["watcher_id"]), set()).add(str(row["window_id"]))

        open_windows = self._rest_get_all(
            "buying_windows",
            "id,company_id,status,window_open_date,window_close_date,why_now,confidence_score,updated_at",
            {"status": "in.(open,closing)", "order": "confidence_score.desc,updated_at.desc"},
        )[:1200]

        comp_rows = self._rest_get_all(
            "companies",
            "id,canonical_name,domain,vertical,hq_city,hq_state",
            {"vertical": "eq.healthcare"},
        )
        companies_by_id = {str(r["id"]): r for r in comp_rows}

        sig_rows = self._rest_get_all(
            "signal_events",
            "id,company_id,signal_type,event_date,title,summary,source_url,raw_payload",
            {"vertical": "eq.healthcare", "order": "event_date.desc"},
        )
        signals_by_company: dict[str, list[dict[str, Any]]] = {}
        for r in sig_rows:
            signals_by_company.setdefault(str(r["company_id"]), []).append(r)

        return watchers, open_windows, companies_by_id, signals_by_company, delivered_by_watcher

    def record_deliveries(
        self,
        deliveries: list[dict[str, Any]],
        notified_watcher_ids: set[str],
        ts_str: str,
    ) -> None:
        if not deliveries and not notified_watcher_ids:
            return
        if self.pg_conn is not None:
            with self.pg_conn.cursor() as cur:
                if deliveries:
                    cur.executemany(
                        """
                        INSERT INTO public.watcher_deliveries (id, workspace_id, watcher_id, window_id, delivered_at, http_status)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (watcher_id, window_id) DO NOTHING
                        """,
                        [
                            (
                                d["id"],
                                d["workspace_id"],
                                d["watcher_id"],
                                d["window_id"],
                                d["delivered_at"],
                                d["http_status"],
                            )
                            for d in deliveries
                        ],
                    )
                if notified_watcher_ids:
                    cur.execute(
                        "UPDATE public.watcher_rules SET last_notified_at = %s WHERE id = ANY(%s)",
                        (ts_str, list(notified_watcher_ids)),
                    )
            self.pg_conn.commit()
            return

        assert self.rest_client is not None
        if deliveries:
            self.rest_client.post(
                f"{self.rest_url}/watcher_deliveries",
                params={"on_conflict": "watcher_id,window_id"},
                headers={"Content-Type": "application/json", "Prefer": "resolution=ignore-duplicates,return=minimal"},
                json=deliveries,
            ).raise_for_status()
        for wid in notified_watcher_ids:
            self.rest_client.patch(
                f"{self.rest_url}/watcher_rules",
                params={"id": f"eq.{wid}"},
                headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
                json={"last_notified_at": ts_str},
            ).raise_for_status()

    def close(self) -> None:
        if self.pg_conn is not None:
            self.pg_conn.close()
        if self.rest_client is not None:
            self.rest_client.close()


def run_notify(dry_run: bool = False, max_per_watcher: int = 5) -> dict[str, Any]:
    secret = (os.getenv("WEBHOOK_SIGNING_SECRET", "") or "signalledger-dev-secret").strip()
    now_ts = _utc_now_str()
    store = _BackendStore()

    try:
        watchers, open_windows, companies_by_id, signals_by_company, delivered_by_watcher = (
            store.load_snapshot()
        )
        summary: dict[str, Any] = {
            "active_watchers_with_webhooks": len(watchers),
            "dry_run": dry_run,
            "deliveries": [],
        }

        if not watchers:
            logger.info("No active watchers with webhook/Slack targets configured.")
            return summary

        records_to_persist: list[dict[str, Any]] = []
        notified_watchers: set[str] = set()

        with httpx.Client(timeout=12.0, follow_redirects=False) as http:
            for watcher in watchers:
                wid = str(watcher["id"])
                target_url = str(watcher.get("delivery_target") or "").strip()
                ok_url, reason = validate_safe_webhook_url(target_url)
                if not ok_url:
                    logger.warning("Skipping unsafe target on watcher %s: %s", wid, reason)
                    continue

                try:
                    spec = json.loads(str(watcher["compiled_spec_json"]))
                except ValueError:
                    continue

                matches = _evaluate_matches_in_memory(
                    spec,
                    open_windows,
                    companies_by_id,
                    signals_by_company,
                    delivered_by_watcher.get(wid, set()),
                    limit=max_per_watcher,
                )

                is_slack = _is_slack_webhook(target_url) or watcher.get("delivery_channel") == "slack"
                logger.info(
                    "[%s] '%s' -> %d new undelivered match(es) (%s).",
                    wid,
                    watcher["name"],
                    len(matches),
                    "Slack" if is_slack else "Webhook",
                )

                for comp, win, sigs in matches:
                    if is_slack:
                        body_dict = build_slack_block_kit(comp, win, sigs)
                        raw_bytes = json.dumps(body_dict).encode("utf-8")
                        headers = {"Content-Type": "application/json"}
                    else:
                        body_dict = build_signed_webhook_json(watcher, comp, win, sigs)
                        raw_bytes = json.dumps(body_dict, separators=(",", ":")).encode("utf-8")
                        headers = {
                            "Content-Type": "application/json",
                            "X-SignalLedger-Event": "buying_window.opened",
                            "X-SignalLedger-Signature": _sign_hmac(raw_bytes, secret),
                        }

                    status_code: int | None = None
                    if dry_run:
                        status_code = 200
                        logger.info(
                            "  [DRY-RUN] %s -> %s (%s)",
                            comp["canonical_name"],
                            "Slack Block Kit" if is_slack else "Signed Webhook",
                            sigs[0]["signal_type"] if sigs else "window",
                        )
                    else:
                        try:
                            resp = http.post(target_url, content=raw_bytes, headers=headers)
                            status_code = resp.status_code
                            logger.info(
                                "  Dispatched %s -> HTTP %d",
                                comp["canonical_name"],
                                status_code,
                            )
                        except httpx.RequestError as exc:
                            status_code = 599
                            logger.warning("  Delivery failed for %s: %s", comp["canonical_name"], exc)

                        records_to_persist.append(
                            {
                                "id": f"dlv_{uuid.uuid4().hex[:16]}",
                                "workspace_id": watcher["workspace_id"],
                                "watcher_id": wid,
                                "window_id": win["id"],
                                "delivered_at": now_ts,
                                "http_status": status_code,
                            }
                        )
                        notified_watchers.add(wid)

                    summary["deliveries"].append(
                        {
                            "watcher_id": wid,
                            "window_id": win["id"],
                            "company": comp["canonical_name"],
                            "channel": "slack" if is_slack else "webhook",
                            "http_status": status_code,
                        }
                    )

        if not dry_run:
            store.record_deliveries(records_to_persist, notified_watchers, now_ts)

        return summary
    finally:
        store.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Automated Slack & signed Webhook watcher dispatcher.")
    parser.add_argument("--dry-run", action="store_true", help="Evaluate & format alerts without POSTing or inserting deliveries.")
    parser.add_argument("--max-per-watcher", type=int, default=5)
    args = parser.parse_args()

    res = run_notify(dry_run=args.dry_run, max_per_watcher=args.max_per_watcher)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
