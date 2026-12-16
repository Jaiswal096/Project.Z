'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface WorkspaceNavProps {
  rightSlot?: ReactNode;
  breadcrumb?: string;
}

const NAV_ITEMS = [
  { href: '/dashboard/prospects', label: 'Prospects', matchPrefix: '/dashboard/prospects' },
  { href: '/dashboard/watchers', label: 'BYOS Watchers', matchPrefix: '/dashboard/watchers' },
  { href: '/dashboard/backtest', label: 'CRM Backtester', matchPrefix: '/dashboard/backtest' },
  { href: '/dashboard/integrations', label: 'Slack & MCP', matchPrefix: '/dashboard/integrations' }
];

export function WorkspaceNav({ rightSlot, breadcrumb }: WorkspaceNavProps) {
  const pathname = usePathname();

  return (
    <header
      data-surface='editorial-light'
      className='sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur print:hidden'
    >
      <div className='mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6'>
        <div className='flex min-w-0 items-center gap-5'>
          <Link href='/' className='flex shrink-0 items-center gap-2'>
            <span className='flex h-6 w-6 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground'>
              S
            </span>
            <span className='text-sm font-semibold tracking-tight text-foreground'>
              SignalLedger
            </span>
          </Link>

          <nav className='flex items-center gap-1 overflow-x-auto text-xs font-medium'>
            {NAV_ITEMS.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors ${
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              href='/'
              className='hidden whitespace-nowrap rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:inline-block'
            >
              60s Live Audit
            </Link>
          </nav>

          {breadcrumb && (
            <span className='hidden truncate font-mono text-[11px] text-muted-foreground/75 xl:inline'>
              / {breadcrumb}
            </span>
          )}
        </div>

        <div className='flex shrink-0 items-center gap-3'>{rightSlot}</div>
      </div>
    </header>
  );
}
