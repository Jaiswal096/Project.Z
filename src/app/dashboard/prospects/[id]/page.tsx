import { notFound } from 'next/navigation';
import { getRepository } from '@/lib/db/repository';
import { AccountDossierView } from '@/features/prospects/components/account-dossier-view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MS_PER_DAY = 86_400_000;

function computeTimeline(openDateIso: string, closeDateIso: string) {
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

export default async function AccountDossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const companyId = decodeURIComponent(id ?? '').trim();
  if (!companyId) notFound();

  const repo = getRepository();
  const dossier = await repo.getAccountDossier(companyId);
  if (!dossier) notFound();

  const primaryWindow = dossier.windows[0] ?? null;
  const citedSet = new Set(primaryWindow?.citedEventIds ?? []);
  const timeline = primaryWindow
    ? computeTimeline(primaryWindow.windowOpenDate, primaryWindow.windowCloseDate)
    : null;

  return (
    <AccountDossierView
      dossier={{
        ...dossier,
        primaryWindow,
        timeline,
        citedSignalCount: dossier.signals.filter((s) => citedSet.has(s.id)).length
      }}
    />
  );
}
