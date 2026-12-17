import { getWatcherRepository } from '@/lib/db/watchers';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';
import { WatchersStudio } from '@/features/watchers/components/watchers-studio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function WatchersPage() {
  const ctx = await getActiveWorkspaceContext();
  const repo = getWatcherRepository();
  const initialRules = ctx ? await repo.listRules(ctx.workspaceId) : [];
  return <WatchersStudio initialRules={initialRules} />;
}
