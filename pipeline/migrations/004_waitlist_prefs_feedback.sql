-- ============================================================================
-- Phase 15E: Design Partner Waitlist, User Preferences & In-App Feedback
-- Safe, additive migration for SignalLedger (Supabase Project #2 ONLY)
-- ============================================================================

-- 1. Design Partner Waitlist (write via server-only API route using secret key;
--    strictly locked down against any public/anon reads)
CREATE TABLE IF NOT EXISTS public.waitlist_leads (
  id TEXT PRIMARY KEY DEFAULT ('wl_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  work_email TEXT NOT NULL UNIQUE,
  company_domain TEXT,
  role TEXT,
  primary_goal TEXT,
  source_page TEXT DEFAULT '/',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

ALTER TABLE public.waitlist_leads ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke direct client access; all inserts go through validated /api/waitlist
REVOKE ALL ON TABLE public.waitlist_leads FROM anon, authenticated;

-- 2. Authenticated Account Preferences (Theme, Accent, Density, Onboarding)
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  surface_theme TEXT NOT NULL DEFAULT 'warm-editorial'
    CHECK (surface_theme IN ('warm-editorial', 'pure-crisp', 'slate-dark', 'midnight-obsidian')),
  accent_color TEXT NOT NULL DEFAULT 'emerald'
    CHECK (accent_color IN ('emerald', 'cobalt', 'amber', 'violet', 'rose')),
  density TEXT NOT NULL DEFAULT 'comfortable'
    CHECK (density IN ('comfortable', 'compact')),
  onboarding_dismissed BOOLEAN NOT NULL DEFAULT false,
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_preferences;
CREATE POLICY "Users manage own preferences"
  ON public.user_preferences
  FOR ALL
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 3. In-App Product Feedback (authenticated insert-only; no public read)
CREATE TABLE IF NOT EXISTS public.user_feedback (
  id TEXT PRIMARY KEY DEFAULT ('fb_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  workspace_id TEXT REFERENCES public.workspaces(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('bug', 'feature', 'data_quality', 'general')),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 3 AND 2000),
  page_path TEXT,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can submit feedback" ON public.user_feedback;
CREATE POLICY "Authenticated users can submit feedback"
  ON public.user_feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
