import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function hasValidHealthSecret(request: NextRequest): boolean {
  const configured = process.env.HEALTH_CHECK_SECRET?.trim();
  const provided = request.headers.get('x-health-secret')?.trim();
  if (!configured || !provided) return false;

  const expectedBuf = Buffer.from(configured, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  const isAuthorized = hasValidHealthSecret(request);

  try {
    const repo = getRepository();
    const stats = await repo.getVerticalStats();

    if (isAuthorized) {
      const totals = Object.values(stats).reduce(
        (acc, v) => ({
          companies: acc.companies + v.companies,
          signals: acc.signals + v.signals,
          openWindows: acc.openWindows + v.openWindows
        }),
        { companies: 0, signals: 0, openWindows: 0 }
      );

      return NextResponse.json(
        {
          status: 'ok',
          latencyMs: Date.now() - startedAt,
          totals,
          verticals: stats,
          timestamp: new Date().toISOString()
        },
        {
          headers: {
            'Cache-Control': 'no-store'
          }
        }
      );
    }

    return NextResponse.json(
      {
        status: 'ok',
        timestamp: new Date().toISOString()
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300'
        }
      }
    );
  } catch (error) {
    console.error('[GET /api/health] Unhealthy:', error);
    return NextResponse.json(
      {
        status: 'error',
        timestamp: new Date().toISOString()
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store'
        }
      }
    );
  }
}
