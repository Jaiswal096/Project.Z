import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';

const clerkHandler = clerkMiddleware();

// Each /dashboard page and API route checks auth itself (`auth.protect()` / `auth()`).
// clerkMiddleware() attaches the auth context when Clerk keys are configured or in
// development keyless mode, while allowing public / and /api/audit routes to start cleanly.
export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const hasClerkKeys = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
  );
  const isPublicLandingRoute =
    request.nextUrl.pathname === '/' || request.nextUrl.pathname === '/api/audit';

  if (
    !hasClerkKeys &&
    (process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true' ||
      (process.env.NODE_ENV !== 'development' && isPublicLandingRoute))
  ) {
    return NextResponse.next();
  }

  return clerkHandler(request, event);
}
export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)'
  ]
};
