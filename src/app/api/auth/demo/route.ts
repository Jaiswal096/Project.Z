import { NextResponse } from 'next/server';
import {
  createSupabaseServerClient,
  DEMO_SANDBOX_COOKIE,
  DEMO_WORKSPACE_ID,
  getActiveWorkspaceContext,
  getSupabasePublicConfig
} from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getActiveWorkspaceContext();
  return NextResponse.json({ workspace: ctx });
}

export async function POST() {
  const response = NextResponse.json({
    ok: true,
    workspaceId: DEMO_WORKSPACE_ID
  });

  response.cookies.set(DEMO_SANDBOX_COOKIE, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24
  });

  return response;
}

export async function DELETE() {
  try {
    if (getSupabasePublicConfig()) {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut().catch(() => undefined);
    }
  } catch {
    // Ignore missing/expired Supabase sessions during cookie sign-out
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(DEMO_SANDBOX_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0
  });
  return response;
}
