import { NextRequest, NextResponse } from 'next/server';
import {
  createSupabaseServerClient,
  DEMO_SANDBOX_COOKIE,
  getSupabasePublicConfig
} from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/dashboard/prospects';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/dashboard/prospects';
  }
  return trimmed;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const nextPath = sanitizeNextPath(request.nextUrl.searchParams.get('next'));

  if (!code || !getSupabasePublicConfig()) {
    return NextResponse.redirect(new URL('/login?error=missing_code', request.url));
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(new URL('/login?error=auth_callback_failed', request.url));
    }

    const response = NextResponse.redirect(new URL(nextPath, request.url));
    response.cookies.set(DEMO_SANDBOX_COOKIE, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production'
    });
    return response;
  } catch {
    return NextResponse.redirect(new URL('/login?error=auth_callback_failed', request.url));
  }
}
