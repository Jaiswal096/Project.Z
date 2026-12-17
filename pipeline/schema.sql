PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  domain TEXT UNIQUE,
  vertical TEXT NOT NULL CHECK(vertical IN ('healthcare', 'tech_infra', 'public_infra')),
  hq_city TEXT,
  hq_state TEXT,
  uei_or_ein TEXT,
  employee_band TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS company_aliases (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  raw_name TEXT NOT NULL,
  raw_address TEXT,
  source_system TEXT NOT NULL,
  match_confidence REAL NOT NULL CHECK(match_confidence >= 0.0 AND match_confidence <= 1.0),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS signal_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vertical TEXT NOT NULL CHECK(vertical IN ('healthcare', 'tech_infra', 'public_infra')),
  signal_type TEXT NOT NULL,
  event_date TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_url TEXT NOT NULL CHECK(length(trim(source_url)) > 0),
  raw_payload TEXT NOT NULL,
  raw_payload_hash TEXT NOT NULL UNIQUE,
  ingested_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS buying_windows (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('open', 'closing', 'closed')),
  window_open_date TEXT NOT NULL,
  window_close_date TEXT NOT NULL,
  why_now TEXT NOT NULL,
  confidence_score REAL NOT NULL CHECK(confidence_score >= 0.0 AND confidence_score <= 1.0),
  cited_event_ids TEXT NOT NULL,
  decision_maker_roles TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reasoning_traces (
  id TEXT PRIMARY KEY,
  buying_window_id TEXT NOT NULL REFERENCES buying_windows(id) ON DELETE CASCADE,
  model_version TEXT NOT NULL,
  input_event_ids TEXT NOT NULL,
  step_by_step_logic TEXT NOT NULL,
  token_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS crm_deals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'ws_demo_sandbox',
  company_name TEXT NOT NULL,
  matched_company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL CHECK(outcome IN ('won', 'lost')),
  close_date TEXT NOT NULL,
  deal_value REAL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS watcher_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'ws_demo_sandbox',
  name TEXT NOT NULL,
  natural_language_prompt TEXT NOT NULL,
  compiled_spec_json TEXT NOT NULL,
  delivery_channel TEXT NOT NULL DEFAULT 'none' CHECK(delivery_channel IN ('none', 'slack', 'webhook')),
  delivery_target TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  match_count INTEGER NOT NULL DEFAULT 0,
  last_evaluated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_companies_vertical ON companies(vertical);
CREATE INDEX IF NOT EXISTS idx_companies_norm_name ON companies(normalized_name);
CREATE INDEX IF NOT EXISTS idx_signals_company_date ON signal_events(company_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_signals_vertical_type ON signal_events(vertical, signal_type);
CREATE INDEX IF NOT EXISTS idx_windows_status_conf ON buying_windows(status, confidence_score DESC);
CREATE INDEX IF NOT EXISTS idx_crm_matched_close ON crm_deals(matched_company_id, close_date);
CREATE INDEX IF NOT EXISTS idx_crm_deals_workspace ON crm_deals(workspace_id, close_date DESC);
CREATE INDEX IF NOT EXISTS idx_watcher_rules_active ON watcher_rules(is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_watcher_rules_workspace ON watcher_rules(workspace_id, is_active, created_at DESC);
