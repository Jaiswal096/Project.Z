import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getAuthMode } from '@/lib/auth-mode';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/supabase/server.ts is strictly server-only.');
}

export const DEMO_SANDBOX_COOKIE = 'sl_demo_sandbox';
export const DEMO_WORKSPACE_ID = 'ws_demo_sandbox';

export type WorkspacePlanTier = 'free' | 'pro' | 'team';

export interface WorkspaceContext {
  mode: 'authenticated' | 'demo_sandbox';
  userId: string | null;
  email: string | null;
  workspaceId: string;
  workspaceName: string;
  planTier: WorkspacePlanTier;
}

export function getSupabasePublicConfig(): { url: string; publishableKey: string } | null {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim() || '';
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    '';

  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const cfg = getSupabasePublicConfig();
  if (!cfg) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }

  const cookieStore = await cookies();

  return createServerClient(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot mutate response cookies directly; src/proxy.ts refreshes sessions.
        }
      }
    }
  });
}

function normalizePlanTier(raw: unknown): WorkspacePlanTier {
  if (raw === 'pro' || raw === 'team') return raw;
  return 'free';
}

async function resolveOrProvisionUserWorkspace(
  userId: string,
  email: string | null
): Promise<{ workspaceId: string; workspaceName: string; planTier: WorkspacePlanTier }> {
  if ((process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase() !== 'supabase') {
    return {
      workspaceId: DEMO_WORKSPACE_ID,
      workspaceName: 'Local SQLite Workspace',
      planTier: 'pro'
    };
  }

  const admin = getSupabaseAdmin();

  const { data: existing, error: lookupError } = await admin
    .from('workspace_members')
    .select('workspace_id, workspaces!inner(id, name, plan_tier)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!lookupError && existing) {
    const rawWs = Array.isArray(existing.workspaces) ? existing.workspaces[0] : existing.workspaces;
    if (rawWs && typeof rawWs === 'object') {
      const ws = rawWs as Record<string, unknown>;
      return {
        workspaceId: String(ws.id),
        workspaceName: String(ws.name ?? 'Personal Workspace'),
        planTier: normalizePlanTier(ws.plan_tier)
      };
    }
  }

  // Fallback for pre-trigger users: provision a personal private workspace cleanly
  const newWsId = `ws_${crypto.randomBytes(8).toString('hex')}`;
  const prefix = (email ?? 'workspace').split('@')[0] || 'workspace';
  const cleanBase =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';
  const slug = `${cleanBase}-${userId.replace(/-/g, '').slice(0, 6)}-${crypto.randomBytes(2).toString('hex')}`;
  const wsName = `${
    prefix
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim() || 'Personal'
  }'s Workspace`;

  const { error: wsErr } = await admin.from('workspaces').insert({
    id: newWsId,
    name: wsName,
    slug,
    plan_tier: 'free'
  });
  if (wsErr) {
    throw new Error(`Failed to provision workspace: ${wsErr.message}`);
  }

  const { error: memberErr } = await admin.from('workspace_members').insert({
    workspace_id: newWsId,
    user_id: userId,
    role: 'owner'
  });
  if (memberErr) {
    throw new Error(`Failed to assign workspace owner: ${memberErr.message}`);
  }

  return {
    workspaceId: newWsId,
    workspaceName: wsName,
    planTier: 'free'
  };
}

export async function getActiveWorkspaceContext(options?: {
  verifyUserForMutation?: boolean;
}): Promise<WorkspaceContext | null> {
  const cookieStore = await cookies();
  const hasDemoCookie = cookieStore.get(DEMO_SANDBOX_COOKIE)?.value === '1';
  const supabaseCfg = getSupabasePublicConfig();

  if (supabaseCfg) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims();

      if (!claimsErr && claimsData?.claims?.sub) {
        if (options?.verifyUserForMutation) {
          const { data: userData, error: userErr } = await supabase.auth.getUser();
          if (userErr || !userData.user) {
            return null;
          }
        }

        const userId = String(claimsData.claims.sub);
        const email = typeof claimsData.claims.email === 'string' ? claimsData.claims.email : null;
        const ws = await resolveOrProvisionUserWorkspace(userId, email);

        return {
          mode: 'authenticated',
          userId,
          email,
          workspaceId: ws.workspaceId,
          workspaceName: ws.workspaceName,
          planTier: ws.planTier
        };
      }
    } catch {
      // Fall through cleanly to demo sandbox / null if JWT verification fails
    }
  }

  const authMode = getAuthMode();
  if (hasDemoCookie || authMode.isShowcaseDemo || authMode.isLocalDevBypass) {
    return {
      mode: 'demo_sandbox',
      userId: null,
      email: null,
      workspaceId: DEMO_WORKSPACE_ID,
      workspaceName: 'Demo Sandbox',
      planTier: 'pro'
    };
  }

  return null;
}
