import { Suspense } from 'react';
import { HydrationBoundary, dehydrate, noop } from '@tanstack/react-query';
import { DataTableSkeleton } from '@/components/data-table/data-table-skeleton';
import { getQueryClient } from '@/lib/query-client';
import { searchParamsCache } from '@/lib/searchparams';
import { getProspects } from '../api/data';
import { prospectQueries } from '../api/queries';
import { ProspectTable } from './prospect-table';

export default function ProspectListingPage() {
  const page = searchParamsCache.get('page');
  const search = searchParamsCache.get('name');
  const pageLimit = searchParamsCache.get('perPage');
  const status = searchParamsCache.get('status');
  const sort = searchParamsCache.get('sort');

  const filters = {
    page,
    limit: pageLimit,
    ...(search && { search }),
    ...(status && { status }),
    ...(sort.length > 0 && { sort: JSON.stringify(sort) })
  };

  const queryClient = getQueryClient();

  void queryClient
    .query({ ...prospectQueries.list(filters), queryFn: () => getProspects(filters) })
    .catch(noop);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Suspense fallback={<DataTableSkeleton columnCount={6} rowCount={6} filterCount={2} />}>
        <ProspectTable />
      </Suspense>
    </HydrationBoundary>
  );
}
