'use client';

import { useDeferredValue } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { parseAsInteger, useQueryStates } from 'nuqs';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { useDataTable } from '@/hooks/use-data-table';
import {
  getColumnFilterParser,
  getSortingStateParser,
  serializeColumnFilter
} from '@/lib/data-table-parsers';
import type { ColumnFilterItem } from '@/lib/data-table-types';
import { cn } from '@/lib/utils';
import { prospectQueries } from '../../api/queries';
import { columns } from './columns';

const urlValue = (filters: ColumnFilterItem[] | null) =>
  filters?.[0] ? serializeColumnFilter(filters[0]) : undefined;

export function ProspectTable() {
  const [params] = useQueryStates({
    page: parseAsInteger.withDefault(1),
    perPage: parseAsInteger.withDefault(10),
    name: getColumnFilterParser('name', 'text'),
    status: getColumnFilterParser('status', 'multiSelect'),
    sort: getSortingStateParser().withDefault([])
  });

  const filters = {
    page: params.page,
    limit: params.perPage,
    ...(urlValue(params.name) && { search: urlValue(params.name) }),
    ...(urlValue(params.status) && { status: urlValue(params.status) }),
    ...(params.sort.length > 0 && { sort: JSON.stringify(params.sort) })
  };

  const key = JSON.stringify(filters);
  const shownKey = useDeferredValue(key);
  const isStale = key !== shownKey;
  const { data } = useSuspenseQuery(prospectQueries.list(JSON.parse(shownKey) as typeof filters));

  const pageCount = Math.ceil(data.total_prospects / params.perPage);

  const { table } = useDataTable({
    data: data.prospects,
    columns,
    pageCount,
    shallow: true,
    debounceMs: 400,
    initialState: {
      columnPinning: { start: [], end: ['actions'] }
    }
  });

  return (
    <DataTable
      table={table}
      aria-busy={isStale}
      className={cn('transition-opacity', isStale && 'opacity-60 delay-150')}
    >
      <DataTableToolbar table={table} />
    </DataTable>
  );
}
