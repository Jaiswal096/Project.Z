import { clerkMiddleware } from '@clerk/nextjs/server';
import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { getAuthMode } from '@/lib/auth-mode';

const clerkHandler = clerkMiddleware();

const DEMO_SANDBOX_COOKIE = 'sl_demo_sandbox';

const PUBLIC_PATHS = [
  '/',
  '/login',
  '/signup',
  '/auth/callback',
  '/api/health',
  '/api/audit',
  '/api/auth/demo'
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((prefix) =>
    prefix === '/' ? pathname === '/' : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function getSupabasePublicEnv(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

function copyCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
  const cacheControl = from.headers.get('cache-control');
  if (cacheControl) {
    to.headers.set('cache-control', cacheControl);
  }
  return to;
}

// Next.js 16 uses src/proxy.ts instead of src/middleware.ts.
export default async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;
  const authMode = getAuthMode();

  let response = NextResponse.next({ request });
  let isAuthenticated = false;

  const supaEnv = getSupabasePublicEnv();
  if (supaEnv) {
    try {
      const supabase = createServerClient(supaEnv.url, supaEnv.key, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet, headers) {
            for (const { name, value } of cookiesToSet) {
              request.cookies.set(name, value);
            }
            response = NextResponse.next({ request });
            for (const { name, value, options } of cookiesToSet) {
              response.cookies.set(name, value, options);
            }
            for (const [headerName, headerVal] of Object.entries(headers)) {
              response.headers.set(headerName, headerVal);
            }
          }
        }
      });

      const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims();
      isAuthenticated = !claimsErr && Boolean(claimsData?.claims?.sub);
    } catch {
      isAuthenticated = false;
    }
  }

  // 1. Always allow public landing, auth portals, health check, audit endpoint, and demo toggle
  if (isPublicPath(pathname)) {
    return response;
  }

  // 2. Local Development Auth Bypass (strictly disabled when NODE_ENV === 'production')
  if (authMode.isLocalDevBypass) {
    response.headers.set('x-auth-mode', 'local-dev-bypass');
    return response;
  }

  const hasDemoCookie = request.cookies.get(DEMO_SANDBOX_COOKIE)?.value === '1';

  // 3. Authenticated Supabase session takes priority cleanly even during showcase mode
  if (isAuthenticated) {
    response.headers.set('x-auth-mode', 'supabase-auth');
    return response;
  }

  // 4. 1-Click Demo Sandbox cookie or explicit Vercel showcase env
  if (hasDemoCookie) {
    response.headers.set('x-auth-mode', 'demo-sandbox');
    return response;
  }

  if (authMode.isShowcaseDemo) {
    response.headers.set('x-auth-mode', 'demo-showcase');
    return response;
  }

  // 5. Clerk fallback when Clerk keys are explicitly configured
  if (authMode.hasClerkKeys) {
    return clerkHandler(request, event);
  }

  // 6. Fail closed on protected dashboard pages & API routes
  if (pathname.startsWith('/api/') || pathname.startsWith('/trpc/')) {
    return copyCookies(response, NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
  }

  if (pathname.startsWith('/dashboard')) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    return copyCookies(response, NextResponse.redirect(loginUrl));
  }

  return response;
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)'
  ]
};
