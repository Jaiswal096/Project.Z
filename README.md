# Project.Z — SignalLedger

Local-first B2B Revenue Intelligence platform built with Next.js 16, SQLite (WAL), a Python `uv` public-record pipeline, and a FastMCP server.

## Repository Layout

- `src/` — Next.js App Router app, editorial landing page (`/`), `/dashboard/*`, and SQLite API routes (`/api/prospects`, `/api/prospects/[id]`, `/api/audit`, `/api/backtest`)
- `pipeline/` — Python `uv` ingestion (`openFDA`, `ClinicalTrials.gov`, `USASpending`, GitHub + DNS), 3-tier entity resolver, buying-window synthesizer, and CRM lift backtester
- `mcp_server/` — FastMCP `revenue-intel` stdio server (`search_buying_windows`, `get_account_dossier`, `get_reasoning_trace`, `get_market_pulse`)
- `data/` — Local runtime SQLite WAL store (`local.db`, gitignored) and sample CRM dataset (`sample_crm_deals.csv`)
- `references/` — Design reference captures (screenshots gitignored)

## Quickstart

```bash
cp env.example.txt .env.local
npm install
uv sync --project pipeline
python pipeline/ingest.py --sources all --limit 75 --days-back 90
python pipeline/engine.py --mode auto --max-companies 150
npm run dev
```

See [AGENTS.md](./AGENTS.md) and [docs/STARTER_README.md](./docs/STARTER_README.md) for template and architecture conventions.
