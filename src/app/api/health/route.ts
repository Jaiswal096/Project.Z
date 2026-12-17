import { NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const startedAt = Date.now();
  const backend = process.env.DB_BACKEND ?? 'sqlite';

  try {
    const repo = getRepository();
    const stats = await repo.getVerticalStats();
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
        backend,
        latencyMs: Date.now() - startedAt,
        capabilities: {
          geminiConfigured: Boolean(
            process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'REPLACE_WITH_YOUR_KEY'
          ),
          apolloConfigured: Boolean(
            process.env.APOLLO_API_KEY && process.env.APOLLO_API_KEY !== 'REPLACE_WITH_YOUR_KEY'
          ),
          hunterConfigured: Boolean(
            process.env.HUNTER_API_KEY && process.env.HUNTER_API_KEY !== 'REPLACE_WITH_YOUR_KEY'
          ),
          showcaseDemoMode: process.env.DEMO_SHOWCASE_MODE === 'true'
        },
        totals,
        verticals: stats,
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
        backend,
        latencyMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : 'Database connectivity check failed.'
      },
      { status: 503 }
    );
  }
}
