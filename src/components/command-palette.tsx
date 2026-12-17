'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'motion/react';
import { VERTICAL_LABELS } from '@/features/audit/types';
import type { ProspectListItem, Vertical } from '@/lib/db/types';

const OPEN_EVENT = 'signalledger:open-command-palette';

const SURFACE_LINKS = [
  {
    label: '60s Live ICP Audit',
    subtitle: 'Public domain scan & evidence match preview',
    href: '/',
    shortcut: 'G H',
    keywords: ['home', 'landing', 'audit', 'icp']
  },
  {
    label: 'Prospects & Buying Windows',
    subtitle: 'Filter verified accounts by vertical & confidence',
    href: '/dashboard/prospects',
    shortcut: 'G P',
    keywords: ['accounts', 'table', 'windows', 'leads']
  },
  {
    label: 'BYOS Watchers Studio',
    subtitle: 'Compile natural-language signal alert rules',
    href: '/dashboard/watchers',
    shortcut: 'G W',
    keywords: ['rules', 'watchers', 'alerts', 'compiler']
  },
  {
    label: 'Zero-Leakage CRM Backtester',
    subtitle: 'Measure signal win-rate lift on historical deals',
    href: '/dashboard/backtest',
    shortcut: 'G B',
    keywords: ['crm', 'csv', 'lift', 'backtest']
  },
  {
    label: 'Slack Alerts & FastMCP',
    subtitle: 'Signed webhooks, cron delivery, and AI agent tools',
    href: '/dashboard/integrations',
    shortcut: 'G I',
    keywords: ['slack', 'webhook', 'mcp', 'claude', 'cursor']
  }
] as const;

const VERTICAL_FILTERS: Array<{
  vertical: Vertical;
  label: string;
  href: string;
}> = [
  {
    vertical: 'healthcare',
    label: VERTICAL_LABELS.healthcare,
    href: '/dashboard/prospects?vertical=healthcare'
  },
  {
    vertical: 'tech_infra',
    label: VERTICAL_LABELS.tech_infra,
    href: '/dashboard/prospects?vertical=tech_infra'
  },
  {
    vertical: 'public_infra',
    label: VERTICAL_LABELS.public_infra,
    href: '/dashboard/prospects?vertical=public_infra'
  }
];

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [accounts, setAccounts] = useState<ProspectListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPalette = useCallback(() => {
    setQuery('');
    setOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery('');
    setLoading(false);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setQuery('');
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
        setLoading(false);
      }
    }

    function handleCustomOpen() {
      openPalette();
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(OPEN_EVENT, handleCustomOpen);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(OPEN_EVENT, handleCustomOpen);
    };
  }, [openPalette]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const delayMs = query.trim().length === 0 ? 0 : 180;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ pageSize: '6' });
        const trimmed = query.trim();
        if (trimmed.length > 0) {
          params.set('search', trimmed);
        }

        const resp = await fetch(`/api/prospects?${params.toString()}`, {
          signal: controller.signal
        });
        if (!resp.ok) {
          setAccounts([]);
          return;
        }
        const data = (await resp.json()) as { items?: ProspectListItem[] };
        if (!controller.signal.aborted) {
          setAccounts(Array.isArray(data.items) ? data.items : []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setAccounts([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  function navigateTo(href: string) {
    closePalette();
    router.push(href);
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          data-surface='editorial-light'
          className='fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh] sm:pt-[15vh]'
          role='dialog'
          aria-modal='true'
          aria-label='SignalLedger quick search'
        >
          <motion.button
            type='button'
            tabIndex={-1}
            aria-label='Close command palette'
            onClick={closePalette}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className='fixed inset-0 bg-foreground/25 backdrop-blur-xs'
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className='glass-panel relative z-10 w-full max-w-xl overflow-hidden rounded-2xl'
          >
            <Command className='flex w-full flex-col' loop>
              <div className='flex items-center gap-2.5 border-b border-border/70 px-4 py-3'>
                <svg
                  className='h-4 w-4 shrink-0 text-muted-foreground'
                  viewBox='0 0 24 24'
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='2'
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  aria-hidden='true'
                >
                  <circle cx='11' cy='11' r='8' />
                  <path d='m21 21-4.3-4.3' />
                </svg>
                <Command.Input
                  ref={inputRef}
                  value={query}
                  onValueChange={setQuery}
                  placeholder='Search verified accounts, jump to workspaces, or filter verticals...'
                  className='w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground'
                />
                {loading && (
                  <span className='shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground'>
                    Searching
                  </span>
                )}
                <button
                  type='button'
                  onClick={closePalette}
                  className='shrink-0 rounded-md border border-border/80 bg-background/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground'
                >
                  ESC
                </button>
              </div>

              <Command.List className='max-h-[60vh] overflow-y-auto p-2'>
                <Command.Empty className='px-3 py-8 text-center text-xs text-muted-foreground'>
                  {loading
                    ? 'Querying SignalLedger accounts...'
                    : 'No matching workspaces or verified accounts found.'}
                </Command.Empty>

                <Command.Group
                  heading='Live Accounts'
                  className='px-1.5 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground'
                >
                  {accounts.map((item) => {
                    const confidencePct = Math.round(item.activeWindow.confidenceScore * 100);
                    return (
                      <Command.Item
                        key={item.company.id}
                        value={`account-${item.company.id}-${item.company.canonicalName}`}
                        keywords={[
                          item.company.canonicalName,
                          item.company.domain ?? '',
                          VERTICAL_LABELS[item.company.vertical],
                          query
                        ]}
                        onSelect={() =>
                          navigateTo(`/dashboard/prospects/${encodeURIComponent(item.company.id)}`)
                        }
                        className='flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors aria-selected:bg-secondary/90 aria-selected:text-foreground'
                      >
                        <div className='min-w-0'>
                          <div className='truncate font-medium text-foreground'>
                            {item.company.canonicalName}
                          </div>
                          <div className='mt-0.5 flex items-center gap-2 font-mono text-[11px] text-muted-foreground'>
                            <span>{VERTICAL_LABELS[item.company.vertical]}</span>
                            {item.company.domain && <span>· {item.company.domain}</span>}
                            {item.company.hqState && <span>· {item.company.hqState}</span>}
                          </div>
                        </div>
                        <span className='shrink-0 rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-foreground'>
                          {confidencePct}%
                        </span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>

                <Command.Separator className='my-1.5 h-px bg-border/60' />

                <Command.Group
                  heading='Workspaces'
                  className='px-1.5 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground'
                >
                  {SURFACE_LINKS.map((surface) => (
                    <Command.Item
                      key={surface.href}
                      value={`surface-${surface.label}`}
                      keywords={[...surface.keywords]}
                      onSelect={() => navigateTo(surface.href)}
                      className='flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-sm transition-colors aria-selected:bg-secondary/90'
                    >
                      <div className='min-w-0'>
                        <div className='font-medium text-foreground'>{surface.label}</div>
                        <div className='truncate text-xs text-muted-foreground'>
                          {surface.subtitle}
                        </div>
                      </div>
                      <span className='shrink-0 font-mono text-[10px] text-muted-foreground'>
                        {surface.shortcut}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>

                <Command.Separator className='my-1.5 h-px bg-border/60' />

                <Command.Group
                  heading='Filter By Vertical'
                  className='px-1.5 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground'
                >
                  {VERTICAL_FILTERS.map((filter) => (
                    <Command.Item
                      key={filter.vertical}
                      value={`vertical-${filter.label}`}
                      keywords={[filter.vertical, filter.label, 'filter', 'vertical']}
                      onSelect={() => navigateTo(filter.href)}
                      className='flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-sm transition-colors aria-selected:bg-secondary/90'
                    >
                      <span className='font-medium text-foreground'>{filter.label}</span>
                      <span className='font-mono text-[11px] text-muted-foreground'>
                        View windows ↗
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
