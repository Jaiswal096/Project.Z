import { getRepository } from '@/lib/db/repository';
import type { Vertical, WindowStatus } from '@/lib/db/types';
import { ProspectsTable } from '@/features/prospects/components/prospects-table';
import type { ProspectsFilterState } from '@/features/prospects/queries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_VERTICALS = new Set<Vertical>(['healthcare', 'tech_infra', 'public_infra']);
const VALID_STATUSES = new Set<WindowStatus>(['open', 'closing', 'closed']);

type SearchParamsInput = Promise<Record<string, string | string[] | undefined>>;

function pickOne(val: string | string[] | undefined): string {
  return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}

export default async function ProspectsPage({ searchParams }: { searchParams: SearchParamsInput }) {
  const sp = await searchParams;

  const rawVert = pickOne(sp.vertical).trim().toLowerCase();
  const vertical: Vertical | 'all' = VALID_VERTICALS.has(rawVert as Vertical)
    ? (rawVert as Vertical)
    : 'all';

  const rawStatus = pickOne(sp.status).trim().toLowerCase();
  const status: WindowStatus | 'all' = VALID_STATUSES.has(rawStatus as WindowStatus)
    ? (rawStatus as WindowStatus)
    : 'all';

  const parsedConf = Number.parseFloat(pickOne(sp.minConfidence));
  const minConfidence = Number.isFinite(parsedConf) && parsedConf > 0 ? Math.min(1, parsedConf) : 0;

  const parsedPage = Number.parseInt(pickOne(sp.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const search = pickOne(sp.search).trim();
  const pageSize = 25;

  const initialFilters: ProspectsFilterState = {
    vertical,
    status,
    minConfidence,
    search,
    page,
    pageSize
  };

  const repo = getRepository();
  const [feed, stats] = await Promise.all([
    repo.listProspects({
      vertical: vertical === 'all' ? undefined : vertical,
      status: status === 'all' ? undefined : status,
      minConfidence: minConfidence > 0 ? minConfidence : undefined,
      search: search || undefined,
      page,
      pageSize
    }),
    repo.getVerticalStats()
  ]);

  return (
    <ProspectsTable
      initialFilters={initialFilters}
      initialData={{
        ...feed,
        totalPages: Math.max(1, Math.ceil(feed.total / feed.pageSize)),
        stats
      }}
    />
  );
}
