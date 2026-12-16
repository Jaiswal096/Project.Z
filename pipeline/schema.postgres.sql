-- Supabase PostgreSQL schema for SignalLedger Revenue Intelligence Engine
-- Mirrors pipeline/schema.sql, src/lib/db/watchers.ts, and src/lib/db/contacts.ts.

-- Enable trigram fuzzy indexing for fast ILIKE and future Postgres-side entity blocking
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.companies (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  domain TEXT UNIQUE,
  vertical TEXT NOT NULL CHECK (vertical IN ('healthcare', 'tech_infra', 'public_infra')),
  hq_city TEXT,
  hq_state TEXT,
  uei_or_ein TEXT,
  employee_band TEXT,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.company_aliases (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  raw_name TEXT NOT NULL,
  raw_address TEXT,
  source_system TEXT NOT NULL,
  match_confidence DOUBLE PRECISION NOT NULL CHECK (match_confidence >= 0.0 AND match_confidence <= 1.0),
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.signal_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  vertical TEXT NOT NULL CHECK (vertical IN ('healthcare', 'tech_infra', 'public_infra')),
  signal_type TEXT NOT NULL,
  event_date TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_url TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
  raw_payload TEXT NOT NULL,
  raw_payload_hash TEXT NOT NULL UNIQUE,
  ingested_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.buying_windows (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('open', 'closing', 'closed')),
  window_open_date TEXT NOT NULL,
  window_close_date TEXT NOT NULL,
  why_now TEXT NOT NULL,
  confidence_score DOUBLE PRECISION NOT NULL CHECK (confidence_score >= 0.0 AND confidence_score <= 1.0),
  cited_event_ids TEXT NOT NULL,
  decision_maker_roles TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.reasoning_traces (
  id TEXT PRIMARY KEY,
  buying_window_id TEXT NOT NULL REFERENCES public.buying_windows(id) ON DELETE CASCADE,
  model_version TEXT NOT NULL,
  input_event_ids TEXT NOT NULL,
  step_by_step_logic TEXT NOT NULL,
  token_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.crm_deals (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  matched_company_id TEXT REFERENCES public.companies(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('won', 'lost')),
  close_date TEXT NOT NULL,
  deal_value DOUBLE PRECISION,
  uploaded_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.watcher_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  natural_language_prompt TEXT NOT NULL,
  compiled_spec_json TEXT NOT NULL,
  delivery_channel TEXT NOT NULL DEFAULT 'none' CHECK (delivery_channel IN ('none', 'slack', 'webhook')),
  delivery_target TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  match_count INTEGER NOT NULL DEFAULT 0,
  last_evaluated_at TEXT,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.decision_makers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  contact_kind TEXT NOT NULL CHECK (contact_kind IN ('person', 'role_target')),
  full_name TEXT,
  job_title TEXT NOT NULL,
  role_bucket TEXT NOT NULL CHECK (role_bucket IN ('champion', 'economic_buyer', 'technical_evaluator', 'compliance_security')),
  work_email TEXT,
  email_status TEXT NOT NULL CHECK (email_status IN ('verified', 'mx_verified', 'extrapolated', 'unverified')),
  phone TEXT,
  linkedin_url TEXT,
  source_provider TEXT NOT NULL CHECK (source_provider IN ('apollo', 'hunter', 'dns_mx_directory')),
  mx_provider TEXT,
  confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.75 CHECK (confidence_score >= 0.0 AND confidence_score <= 1.0),
  enriched_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- Standard B-Tree & Foreign-Key indexes
CREATE INDEX IF NOT EXISTS idx_companies_vertical ON public.companies (vertical);
CREATE INDEX IF NOT EXISTS idx_companies_norm_name ON public.companies (normalized_name);
CREATE INDEX IF NOT EXISTS idx_aliases_company ON public.company_aliases (company_id);
CREATE INDEX IF NOT EXISTS idx_signals_company_date ON public.signal_events (company_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_signals_vertical_type ON public.signal_events (vertical, signal_type);
CREATE INDEX IF NOT EXISTS idx_windows_status_conf ON public.buying_windows (status, confidence_score DESC);
CREATE INDEX IF NOT EXISTS idx_windows_company ON public.buying_windows (company_id);
CREATE INDEX IF NOT EXISTS idx_traces_window ON public.reasoning_traces (buying_window_id);
CREATE INDEX IF NOT EXISTS idx_crm_matched_close ON public.crm_deals (matched_company_id, close_date);
CREATE INDEX IF NOT EXISTS idx_watcher_rules_active ON public.watcher_rules (is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_makers_company ON public.decision_makers (company_id, confidence_score DESC);

-- Trigram GIN indexes for sub-10ms fuzzy ILIKE search & entity resolution
CREATE INDEX IF NOT EXISTS idx_companies_canonical_trgm ON public.companies USING gin (canonical_name extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_companies_normalized_trgm ON public.companies USING gin (normalized_name extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_windows_why_now_trgm ON public.buying_windows USING gin (why_now extensions.gin_trgm_ops);

-- Mandatory Security Lock: enable RLS with zero public policies so publishable/anon keys cannot expose data.
-- Server-only Next.js routes use service_role / secret keys (BYPASSRLS); Python workers connect over Supavisor.
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signal_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buying_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reasoning_traces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watcher_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_makers ENABLE ROW LEVEL SECURITY;
