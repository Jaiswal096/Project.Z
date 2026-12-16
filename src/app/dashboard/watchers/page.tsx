import { getWatcherRepository } from '@/lib/db/watchers';
import { WatchersStudio } from '@/features/watchers/components/watchers-studio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function WatchersPage() {
  const repo = getWatcherRepository();
  const initialRules = await repo.listRules();
  return <WatchersStudio initialRules={initialRules} />;
}
