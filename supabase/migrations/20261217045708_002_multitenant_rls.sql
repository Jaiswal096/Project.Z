-- ============================================================================
-- Phase 14A: Multi-Tenant Workspaces, Subscriptions & Strict Workspace RLS
-- Safe, additive migration for SignalLedger (Supabase Project #2 ONLY)
-- Hardened: SECURITY DEFINER helper & auth trigger live in non-exposed `private` schema
-- ============================================================================

-- 0. Non-exposed schema for RLS helpers & auth triggers (prevents Data API RPC exposure)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role, supabase_auth_admin;

-- 1. Core tenant tables
CREATE TABLE IF NOT EXISTS public.workspaces (
  id TEXT PRIMARY KEY DEFAULT ('ws_' || replace(gen_random_uuid()::text, '-', '')),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan_tier TEXT NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'pro', 'team')),
  stripe_customer_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id TEXT NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id TEXT PRIMARY KEY DEFAULT ('sub_' || replace(gen_random_uuid()::text, '-', '')),
  workspace_id TEXT NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
  stripe_subscription_id TEXT UNIQUE,
  stripe_price_id TEXT,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (
    status IN ('inactive', 'trialing', 'active', 'past_due', 'canceled', 'unpaid')
  ),
  current_period_end TEXT,
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

-- 2. Seed read-only investor demo workspace so existing rows migrate cleanly
INSERT INTO public.workspaces (id, name, slug, plan_tier)
VALUES ('ws_demo_sandbox', 'SignalLedger Demo Workspace', 'demo-sandbox', 'pro')
ON CONFLICT (id) DO NOTHING;

-- 3. Scope private tenant tables (watcher_rules + crm_deals) by workspace_id
ALTER TABLE public.watcher_rules
  ADD COLUMN IF NOT EXISTS workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE CASCADE;

UPDATE public.watcher_rules
SET workspace_id = 'ws_demo_sandbox'
WHERE workspace_id IS NULL;

ALTER TABLE public.watcher_rules
  ALTER COLUMN workspace_id SET DEFAULT 'ws_demo_sandbox',
  ALTER COLUMN workspace_id SET NOT NULL;

ALTER TABLE public.crm_deals
  ADD COLUMN IF NOT EXISTS workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE CASCADE;

UPDATE public.crm_deals
SET workspace_id = 'ws_demo_sandbox'
WHERE workspace_id IS NULL;

ALTER TABLE public.crm_deals
  ALTER COLUMN workspace_id SET DEFAULT 'ws_demo_sandbox',
  ALTER COLUMN workspace_id SET NOT NULL;

-- 4. Indexes for tenant-scoped queries
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members (user_id);
CREATE INDEX IF NOT EXISTS idx_watcher_rules_workspace ON public.watcher_rules (workspace_id, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_deals_workspace ON public.crm_deals (workspace_id, close_date DESC);

-- 5. Zero-recursion RLS membership check (non-exposed schema + hardened search_path)
DROP FUNCTION IF EXISTS public.is_workspace_member(TEXT);

CREATE OR REPLACE FUNCTION private.is_workspace_member(target_workspace_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.workspace_members wm
      WHERE wm.workspace_id = target_workspace_id
        AND wm.user_id = (SELECT auth.uid())
    ),
    FALSE
  );
$$;

REVOKE ALL ON FUNCTION private.is_workspace_member(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_workspace_member(TEXT) TO authenticated, service_role;

-- 6. Auto-provision a private workspace whenever a new user signs up
CREATE OR REPLACE FUNCTION private.handle_new_user_workspace()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_ws_id TEXT := 'ws_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  email_prefix TEXT := split_part(COALESCE(NEW.email, 'workspace'), '@', 1);
  slug_base TEXT := COALESCE(
    NULLIF(trim(both '-' FROM lower(regexp_replace(email_prefix, '[^a-zA-Z0-9]+', '-', 'g'))), ''),
    'workspace'
  );
  clean_slug TEXT := slug_base || '-' || substr(replace(NEW.id::text, '-', ''), 1, 6);
  ws_name TEXT := initcap(replace(email_prefix, '.', ' ')) || '''s Workspace';
BEGIN
  INSERT INTO public.workspaces (id, name, slug, plan_tier)
  VALUES (new_ws_id, ws_name, clean_slug, 'free');

  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (new_ws_id, NEW.id, 'owner');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_user_workspace() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_workspace ON auth.users;
CREATE TRIGGER on_auth_user_created_workspace
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_user_workspace();

-- 7. Enable RLS and lock down all tenant tables
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- workspaces: members can read; writes stay server/webhook-only
DROP POLICY IF EXISTS "workspaces_select_member" ON public.workspaces;
CREATE POLICY "workspaces_select_member"
  ON public.workspaces FOR SELECT TO authenticated
  USING (private.is_workspace_member(id));

-- workspace_members: users can see memberships in workspaces they belong to
DROP POLICY IF EXISTS "workspace_members_select_member" ON public.workspace_members;
CREATE POLICY "workspace_members_select_member"
  ON public.workspace_members FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

-- subscriptions: members can view their workspace billing state (writes stay webhook/server-only)
DROP POLICY IF EXISTS "subscriptions_select_member" ON public.subscriptions;
CREATE POLICY "subscriptions_select_member"
  ON public.subscriptions FOR SELECT TO authenticated
  USING (private.is_workspace_member(workspace_id));

-- watcher_rules: full CRUD strictly scoped to the user's own workspace
DROP POLICY IF EXISTS "watcher_rules_member_all" ON public.watcher_rules;
CREATE POLICY "watcher_rules_member_all"
  ON public.watcher_rules FOR ALL TO authenticated
  USING (private.is_workspace_member(workspace_id))
  WITH CHECK (private.is_workspace_member(workspace_id));

-- crm_deals: full CRUD strictly scoped to the user's own workspace
DROP POLICY IF EXISTS "crm_deals_member_all" ON public.crm_deals;
CREATE POLICY "crm_deals_member_all"
  ON public.crm_deals FOR ALL TO authenticated
  USING (private.is_workspace_member(workspace_id))
  WITH CHECK (private.is_workspace_member(workspace_id));
