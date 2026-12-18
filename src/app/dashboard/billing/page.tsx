import { redirect } from 'next/navigation';
import { getWatcherRepository } from '@/lib/db/watchers';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';
import BillingView from './billing-view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function Page() {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) {
    redirect('/login?next=/dashboard/billing');
  }

  const rules = await getWatcherRepository().listRules(ctx.workspaceId);
  const activeWatcherCount = rules.filter((rule) => rule.isActive).length;

  return (
    <BillingView
      workspaceId={ctx.workspaceId}
      workspaceName={ctx.workspaceName}
      planTier={ctx.planTier}
      mode={ctx.mode}
      email={ctx.email}
      activeWatcherCount={activeWatcherCount}
      totalWatcherCount={rules.length}
    />
  );
}
