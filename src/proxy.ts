import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { getAuthMode } from '@/lib/auth-mode';

const clerkHandler = clerkMiddleware();

const PUBLIC_PATHS = [
  '/',
  '/api/health',
  '/api/audit',
  '/api/prospects',
  '/api/backtest',
  '/api/alerts',
  '/api/watchers'
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((prefix) =>
    prefix === '/' ? pathname === '/' : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

// Next.js 16 uses src/proxy.ts instead of src/middleware.ts.
export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;
  const authMode = getAuthMode();

  // 1. Local Development Auth Bypass (strictly disabled when NODE_ENV === 'production')
  if (authMode.isLocalDevBypass) {
    const response = NextResponse.next();
    response.headers.set('x-auth-mode', 'local-dev-bypass');
    return response;
  }

  // 2. Live Investor / YC Showcase Mode on Vercel (explicit server env DEMO_SHOWCASE_MODE=true)
  if (authMode.isShowcaseDemo) {
    const response = NextResponse.next();
    response.headers.set('x-auth-mode', 'demo-showcase');
    return response;
  }

  // 3. Always allow public PLG audit landing page, health check, & public API routes
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // 4. Clerk Auth Context when Clerk keys are configured
  if (authMode.hasClerkKeys) {
    return clerkHandler(request, event);
  }

  // 4. Production Auth Gate Hook (Phase 10: wire @supabase/ssr getUser() session check here)
  const hasSessionCookie =
    request.cookies.has('sb-access-token') ||
    request.cookies
      .getAll()
      .some((c) => c.name.startsWith('sb-') && c.name.endsWith('-auth-token'));

  if (!hasSessionCookie && pathname.startsWith('/dashboard')) {
    const loginUrl = new URL('/', request.url);
    loginUrl.searchParams.set('authRequired', 'true');
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)'
  ]
};
