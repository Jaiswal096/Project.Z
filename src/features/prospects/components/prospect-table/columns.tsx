'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { Icons } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { SignalDateBadge } from '@/features/landing/components/signal-badge';
import type { DataTableFeatures } from '@/lib/data-table-features';
import { cn } from '@/lib/utils';
import type { ProspectAccount } from '../../api/types';

const STATUS_OPTIONS = [
  { label: 'Qualified', value: 'Qualified' },
  { label: 'Active Window', value: 'Active Window' },
  { label: 'Watchlist', value: 'Watchlist' }
];

export const columns: ColumnDef<DataTableFeatures, ProspectAccount>[] = [
  {
    id: 'name',
    accessorKey: 'companyName',
    header: ({ column }) => <DataTableColumnHeader column={column} label='Company' />,
    cell: ({ row }) => {
      const account = row.original;
      return (
        <div className='min-w-[210px] space-y-0.5'>
          <Link
            href={`/dashboard/prospects/${account.id}`}
            className='text-foreground font-medium hover:underline'
          >
            {account.companyName}
          </Link>
          <div className='text-muted-foreground flex items-center gap-2 text-xs'>
            <span className='font-mono'>{account.domain}</span>
            <span>·</span>
            <span>{account.headquarters}</span>
          </div>
        </div>
      );
    },
    meta: {
      label: 'Company',
      placeholder: 'Search companies, domains, HQ...',
      variant: 'text',
      icon: Icons.building
    },
    enableColumnFilter: true
  },
  {
    id: 'status',
    accessorKey: 'status',
    enableSorting: false,
    header: ({ column }) => <DataTableColumnHeader column={column} label='Stage' />,
    cell: ({ row }) => {
      const status = row.original.status;
      return (
        <Badge variant={status === 'Qualified' ? 'default' : 'outline'} className='font-mono'>
          {status}
        </Badge>
      );
    },
    enableColumnFilter: true,
    meta: {
      label: 'Stage',
      variant: 'multiSelect',
      options: STATUS_OPTIONS
    }
  },
  {
    id: 'latestSignal',
    header: 'Latest Signal',
    enableSorting: false,
    cell: ({ row }) => {
      const latest = row.original.signals[0];
      if (!latest) return null;
      return (
        <div className='min-w-[230px] space-y-1'>
          <SignalDateBadge dateLabel={latest.displayDate} category={latest.category} />
          <p className='text-muted-foreground truncate text-xs'>{latest.title}</p>
        </div>
      );
    }
  },
  {
    id: 'daysLeft',
    accessorFn: (row) => row.contactWindow.daysLeft,
    header: ({ column }) => <DataTableColumnHeader column={column} label='Window' />,
    cell: ({ row }) => {
      const cw = row.original.contactWindow;
      return (
        <div className='space-y-0.5'>
          <p className='text-foreground font-mono text-xs font-medium tabular-nums'>
            {cw.daysLeft}d left
          </p>
          <p className='text-muted-foreground text-xs'>{cw.statusLabel}</p>
        </div>
      );
    }
  },
  {
    id: 'score',
    accessorKey: 'score',
    header: ({ column }) => <DataTableColumnHeader column={column} label='Score' />,
    cell: ({ row }) => (
      <span className='font-mono text-xs font-semibold tabular-nums'>{row.original.score}/100</span>
    )
  },
  {
    id: 'actions',
    cell: ({ row }) => (
      <Link
        href={`/dashboard/prospects/${row.original.id}`}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 px-2.5 text-xs')}
      >
        <span>Dossier</span>
        <Icons.arrowRight className='size-3' />
      </Link>
    )
  }
];
