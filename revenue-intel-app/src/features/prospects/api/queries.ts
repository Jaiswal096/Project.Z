import { mutationOptions, queryOptions } from '@tanstack/react-query';
import { getProspectById, getProspects, runCompanyUrlAudit } from './service';
import type { ProspectFilters } from './types';

export const prospectQueries = {
  all: () => ['prospects'] as const,
  list: (filters: ProspectFilters) =>
    queryOptions({
      queryKey: [...prospectQueries.all(), 'list', filters] as const,
      queryFn: () => getProspects(filters)
    }),
  detail: (id: number) =>
    queryOptions({
      queryKey: [...prospectQueries.all(), 'detail', id] as const,
      queryFn: () => getProspectById(id)
    })
};

export const prospectMutations = {
  auditUrl: () =>
    mutationOptions({
      mutationFn: (url: string) => runCompanyUrlAudit(url)
    })
};
