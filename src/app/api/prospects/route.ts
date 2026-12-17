import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import type { Vertical, WindowStatus } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_VERTICALS = new Set<Vertical>(['healthcare', 'tech_infra', 'public_infra']);
const VALID_STATUSES = new Set<WindowStatus>(['open', 'closing', 'closed']);

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(max, parsed);
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;

    const rawVertical = sp.get('vertical')?.trim().toLowerCase();
    const vertical =
      rawVertical && rawVertical !== 'all' && VALID_VERTICALS.has(rawVertical as Vertical)
        ? (rawVertical as Vertical)
        : undefined;

    const rawStatus = sp.get('status')?.trim().toLowerCase();
    const status =
      rawStatus && rawStatus !== 'all' && VALID_STATUSES.has(rawStatus as WindowStatus)
        ? (rawStatus as WindowStatus)
        : undefined;

    const rawMinConf = sp.get('minConfidence');
    let minConfidence: number | undefined;
    if (rawMinConf !== null && rawMinConf.trim() !== '') {
      const parsed = Number.parseFloat(rawMinConf);
      if (Number.isFinite(parsed)) {
        minConfidence = Math.min(1, Math.max(0, parsed));
      }
    }

    const search = sp.get('search')?.trim() || undefined;
    const page = parsePositiveInt(sp.get('page'), 1, 1000);
    const pageSize = parsePositiveInt(sp.get('pageSize'), 25, 100);
    const includeStats = sp.get('includeStats') !== 'false';

    const repo = getRepository();
    const [feed, stats] = await Promise.all([
      repo.listProspects({ vertical, status, minConfidence, search, page, pageSize }),
      includeStats ? repo.getVerticalStats() : Promise.resolve(undefined)
    ]);

    return NextResponse.json(
      {
        ...feed,
        totalPages: Math.max(1, Math.ceil(feed.total / feed.pageSize)),
        ...(stats ? { stats } : {})
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300'
        }
      }
    );
  } catch (error) {
    console.error('[GET /api/prospects] Error:', error);
    return NextResponse.json(
      { error: 'Failed to query buying windows from local repository.' },
      { status: 500 }
    );
  }
}
