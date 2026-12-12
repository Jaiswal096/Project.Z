import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MS_PER_DAY = 86_400_000;

function computeWindowTimeline(openDateIso: string, closeDateIso: string) {
  const openMs = Date.parse(`${openDateIso.slice(0, 10)}T00:00:00Z`);
  const closeMs = Date.parse(`${closeDateIso.slice(0, 10)}T00:00:00Z`);
  const nowMs = Date.now();

  if (!Number.isFinite(openMs) || !Number.isFinite(closeMs) || closeMs <= openMs) {
    return { totalDays: 0, elapsedDays: 0, daysRemaining: 0, progressPct: 0, isUrgent: false };
  }

  const totalDays = Math.max(1, Math.round((closeMs - openMs) / MS_PER_DAY));
  const elapsedDays = Math.max(0, Math.round((nowMs - openMs) / MS_PER_DAY));
  const daysRemaining = Math.max(0, Math.ceil((closeMs - nowMs) / MS_PER_DAY));
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));

  return {
    totalDays,
    elapsedDays,
    daysRemaining,
    progressPct,
    isUrgent: daysRemaining > 0 && daysRemaining <= 30
  };
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const companyId = decodeURIComponent(id ?? '').trim();

    if (!companyId || companyId.length > 128) {
      return NextResponse.json({ error: 'Invalid company ID.' }, { status: 400 });
    }

    const repo = getRepository();
    const dossier = await repo.getAccountDossier(companyId);

    if (!dossier) {
      return NextResponse.json(
        { error: `Account dossier '${companyId}' not found.` },
        { status: 404 }
      );
    }

    const primaryWindow = dossier.windows[0] ?? null;
    const citedSet = new Set(primaryWindow?.citedEventIds ?? []);
    const timeline = primaryWindow
      ? computeWindowTimeline(primaryWindow.windowOpenDate, primaryWindow.windowCloseDate)
      : null;

    return NextResponse.json({
      ...dossier,
      primaryWindow,
      timeline,
      citedSignalCount: dossier.signals.filter((s) => citedSet.has(s.id)).length
    });
  } catch (error) {
    console.error('[GET /api/prospects/[id]] Error:', error);
    return NextResponse.json(
      { error: 'Failed to load account dossier.' },
      { status: 500 }
    );
  }
}
