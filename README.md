# SignalLedger (`Project.Z`)

**Verified Buying-Window Intelligence for MedTech & BioPharma Revenue Teams.**

SignalLedger identifies commercial accounts entering urgent operational buying windows triggered by public regulatory, clinical, and contract filings—anchoring outreach timing to verifiable public records instead of static firmographics.

---

## Mission

Life-sciences and MedTech commercial teams waste outbound cycles prospecting accounts with zero near-term operational catalyst. SignalLedger indexes primary public records (`openFDA` 510(k) / De Novo clearances, Class I/II recalls & CGMP enforcement actions, FDA MedWatch safety alerts, `ClinicalTrials.gov` Phase 2/3 trials, and federal `USASpending.gov` contract renewals) and converts raw filings into structured `15–180` day buying windows complete with cited evidence URLs, persona angles, and temporal CRM lift proof.

---

## Production Architecture

| Layer | Stack & Responsibility |
| --- | --- |
| **Web & API** | **Next.js 16 (App Router)**, React 19, TypeScript 7, Tailwind CSS v4, Editorial Liquid-Glass UI (`src/app/`, `src/features/`) |
| **Database & Multi-Tenant Auth** | **Supabase PostgreSQL** + **`@supabase/ssr`** — JWT verification via `supabase.auth.getClaims()` (`getUser()` on mutations), strict Postgres Row-Level Security across `workspaces`, `workspace_members`, `watcher_rules`, and `crm_deals`, plus an isolated `ws_demo_sandbox` preview mode |
| **AI Synthesis & Disambiguation** | **Gemini 2.5 Flash** — live domain ICP matching (`POST /api/audit`), cited executive pre-call briefs (`POST /api/prospects/[id]/brief`), natural-language BYOS watcher compilation (`POST /api/watchers`), and Tier-3 ambiguous entity resolution |
| **Ingestion & Alert Automation** | **Python 3.12 (`uv`) + GitHub Actions** (`.github/workflows/daily-ingest.yml`) — concurrent async public-record ingestion into Supabase over IPv4 Session Pooler, HMAC-SHA256 webhook dispatch (`src/app/api/alerts`), and a **FastMCP** stdio server (`mcp_server/server.py`) |

---

## Core Engineering

### 1. Three-Tier Entity Resolution (`pipeline/resolver.py`)

Public filings scatter company names across unlinked identifiers (FDA applicants vs. clinical trial sponsors vs. SAM UEIs). `pipeline/resolver.py` merges records without quadratic scans while protecting merge precision:

- **Tier 1 — Exact Deterministic Identifiers:** Hard-rejects conflicting verified root domains; exact-matches normalized root domains (`normalize_domain`), federal UEI/EINs (`normalize_uei`), and canonicalized legal names (stripping trailing suffixes such as `Inc.`, `LLC`, `GmbH`, `Ltd.`, and expanding standard federal/B2B abbreviations).
- **6 Blocking Key Families:** Avoids $O(N^2)$ scans via `compute_blocking_keys`:
  1. `dom:` — normalized corporate root domain
  2. `uei:` — normalized federal UEI / EIN
  3. `{vertical}:tok:` — leading canonical token
  4. `{vertical}:pfx:` — 3-character leading token prefix
  5. `{vertical}:cmp:` — 4-character whitespace-collapsed brand prefix (`LockheedMartin` ↔ `Lockheed Martin`)
  6. `{vertical}:acr:` — multi-word initials & short acronym block (`GDIT` ↔ `General Dynamics Information Technology`)
  *(plus `{vertical}:st:` headquarters state context when available)*
- **5 Tier-2 Precision Guards (`[0.76, 0.92)` Ambiguous Gate):**
  1. **Generic Single-Word Subset Cap:** Caps single overlapping generic tokens (`Summit` vs. `Summit Surgical Robotics`) at `0.65`.
  2. **Short Single-Token Distinct Brand Cap:** Prevents false auto-merges on single-token lookalikes (`Vanta` vs. `Manta`) by capping below `0.92`.
  3. **Conflicting Sector Qualifiers (`-0.28`):** Penalizes mutually exclusive industry qualifiers (`Therapeutics` vs. `Diagnostics`, `Surgical` vs. `Hospital`).
  4. **Directional Geographic Antonyms (`-0.30`):** Penalizes opposing regional modifiers (`Pacific` vs. `Atlantic`, `North` vs. `South`).
  5. **Differing Explicit Federal UEIs (`-0.20`):** Penalizes fuzzy candidates carrying conflicting government entity identifiers.
- **Tier 3 — Structured Gemini Tie-Breaker (`[0.76, 0.92)`):** Invokes Gemini 2.5 Flash only inside the ambiguous band with strict Pydantic `EntityMatchVerdict` JSON schema validation (`offline` runs conservatively reject unverified pairs to preserve precision; validated by a 50-pair offline test benchmark in `pipeline/tests/test_resolver.py`).

### 2. Temporal Zero-Leakage CRM Backtesting (`src/lib/backtest/ts-engine.ts` & `pipeline/backtest.py`)

Evaluates whether public buying signals predicted historical deal wins without future lookahead leakage:

- Normalizes uploaded CRM CSV exports (`company_name`, `outcome`, `close_date`, `deal_value`) and resolves each deal against `companies`.
- Enforces strict **pre-close temporal alignment**: a signal counts only when `minLeadDays <= (close_date - event_date) <= maxLeadDays` (default `15–180` days *before* close).
- Computes baseline vs. signal-present win rates, calibrated conversion lift, won-deal signal recall, signal-attributed revenue, and L2-regularized Logistic Regression feature weights (`C=1.0`).
- Synthetic sample runs (`useSample: true`) are explicitly watermarked as `SIMULATED DEMO DATA` in the UI so demonstration metrics are never confused with uploaded customer CRM results.

---

## Product Surfaces

| Route | Purpose |
| --- | --- |
| `/` | Public 60-second live ICP audit & editorial preview |
| `/dashboard/prospects` | Buying-window feed, vertical filters, executive pre-call brief generator & contact committee enrichment |
| `/dashboard/watchers` | Natural-language BYOS Watcher AST compiler & rule studio |
| `/dashboard/backtest` | Zero-leakage historical CRM CSV lift backtester |
| `/dashboard/integrations` | Signed HMAC-SHA256 webhook tester & FastMCP configuration |
| `/dashboard/billing` | Design Partner & 30-day pilot access workspace status |
| `/legal/privacy`, `/legal/terms`, `/legal/dpa`, `/security` | Public privacy, terms, sub-processor DPA, and security controls |

---

## Local Development & Verification

```bash
# 1. Configure environment (copy placeholders and set local/Supabase keys)
cp env.example.txt .env.local

# 2. Install frontend dependencies & run Next.js
npm install
npm run dev

# 3. Install isolated Python pipeline environment
uv sync --project pipeline
uv run --project pipeline pytest pipeline/tests/test_resolver.py -v

# 4. Run live public-record ingestion + window synthesis + CRM backtest
uv run --project pipeline python pipeline/async_ingest.py --sources all --limit 50 --full-refresh

# 5. Quality gates
npm run lint
npx tsc --noEmit
npm run build
```

See [AGENTS.md](./AGENTS.md) for codebase conventions and repository boundaries.
