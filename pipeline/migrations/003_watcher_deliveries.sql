-- ============================================================================
-- Stage 15D: Automated Slack/Webhook Delivery Deduplication Ledger
-- Target: SignalLedger Supabase Project #2 ONLY
-- ============================================================================

ALTER TABLE public.watcher_rules
  ADD COLUMN IF NOT EXISTS last_notified_at TEXT;

CREATE TABLE IF NOT EXISTS public.watcher_deliveries (
  id TEXT PRIMARY KEY DEFAULT ('dlv_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  workspace_id TEXT NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  watcher_id TEXT NOT NULL REFERENCES public.watcher_rules(id) ON DELETE CASCADE,
  window_id TEXT NOT NULL REFERENCES public.buying_windows(id) ON DELETE CASCADE,
  delivered_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  http_status INTEGER,
  UNIQUE (watcher_id, window_id)
);

CREATE INDEX IF NOT EXISTS idx_watcher_deliveries_workspace
  ON public.watcher_deliveries (workspace_id, delivered_at DESC);

CREATE INDEX IF NOT EXISTS idx_watcher_deliveries_watcher
  ON public.watcher_deliveries (watcher_id, window_id);

ALTER TABLE public.watcher_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "watcher_deliveries_select_member" ON public.watcher_deliveries;
CREATE POLICY "watcher_deliveries_select_member"
  ON public.watcher_deliveries FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));
