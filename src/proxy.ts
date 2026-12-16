import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';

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
  const hasClerkKeys = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
  );

  // 1. Local Development Auth Bypass (strictly disabled in production)
  if (
    !hasClerkKeys &&
    process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true' &&
    process.env.NODE_ENV !== 'production'
  ) {
    const response = NextResponse.next();
    response.headers.set('x-auth-mode', 'local-dev-bypass');
    return response;
  }

  // 2. Always allow public PLG audit landing page & public API routes
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // 3. Clerk Auth Context when Clerk keys are configured
  if (hasClerkKeys) {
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
