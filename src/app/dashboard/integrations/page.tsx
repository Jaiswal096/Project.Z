import { getRepository } from '@/lib/db/repository';
import { IntegrationsPanel } from '@/features/alerts/components/integrations-panel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function IntegrationsPage() {
  const repo = getRepository();
  const feed = await repo.listProspects({ status: 'open', page: 1, pageSize: 8 });

  return <IntegrationsPanel accounts={feed.items} repoRootPath={process.cwd()} />;
}
