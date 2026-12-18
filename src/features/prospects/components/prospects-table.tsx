'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { OnboardingChecklist } from '@/components/onboarding-checklist';
import { WorkspaceNav } from '@/components/workspace-nav';
import {
  WarningLetterDetails,
  WarningLetterRemediationPill
} from '@/components/warning-letter-badges';
import { downloadProspectsCsv } from '@/lib/download-csv';
import { type ColumnDef, FlexRender, tableFeatures, useTable } from '@tanstack/react-table';
import type { ProspectListItem, Vertical, WindowStatus } from '@/lib/db/types';
import {
  formatShortMonospaceDate,
  formatSignalLabel,
  VERTICAL_LABELS
} from '@/features/audit/types';
import {
  fetchProspectsFeed,
  type ProspectsFeedResponse,
  type ProspectsFilterState
} from '../queries';

interface ProspectsTableProps {
  initialData: ProspectsFeedResponse;
  initialFilters: ProspectsFilterState;
}

const prospectTableFeatures = tableFeatures({});

const VERTICAL_PILL_CLASSES: Record<Vertical, string> = {
  healthcare: 'vertical-pill-healthcare',
  tech_infra: 'vertical-pill-tech_infra',
  public_infra: 'vertical-pill-public_infra'
};

function ConfidenceRadialRing({ pct }: { pct: number }) {
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, pct));
  const offset = circumference - (clamped / 100) * circumference;
  return (
    <svg
      width='24'
      height='24'
      viewBox='0 0 24 24'
      aria-hidden='true'
      className='shrink-0 -rotate-90'
    >
      <circle cx='12' cy='12' r={radius} fill='none' stroke='var(--secondary)' strokeWidth='2.75' />
      <circle
        cx='12'
        cy='12'
        r={radius}
        fill='none'
        stroke='var(--primary)'
        strokeWidth='2.75'
        strokeLinecap='round'
        strokeDasharray={circumference}
        strokeDashoffset={offset}
      />
    </svg>
  );
}

function getStatusBadge(status: WindowStatus) {
  if (status === 'open') {
    return 'border-signal-active/30 bg-signal-active-soft text-signal-active';
  }
  if (status === 'closing') {
    return 'border-signal-warn/30 bg-signal-warn-soft text-signal-warn';
  }
  return 'border-border bg-secondary text-muted-foreground';
}

function daysUntil(isoDate: string): number {
  const ms = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.ceil((ms - Date.now()) / 86_400_000));
}

const PROSPECTS_COLUMNS: ColumnDef<typeof prospectTableFeatures, ProspectListItem>[] = [
  {
    id: 'account',
    header: 'Account',
    cell: ({ row }) => {
      const { company } = row.original;
      const loc = [company.hqCity, company.hqState].filter(Boolean).join(', ');
      return (
        <div className='max-w-[270px] min-w-[210px]'>
          <Link
            href={`/dashboard/prospects/${encodeURIComponent(company.id)}`}
            prefetch={true}
            className='text-foreground font-semibold hover:underline'
          >
            {company.canonicalName}
          </Link>
          <div className='mt-1 flex flex-wrap items-center gap-1.5'>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${VERTICAL_PILL_CLASSES[company.vertical]}`}
            >
              {VERTICAL_LABELS[company.vertical]}
            </span>
            {(company.domain || loc) && (
              <span className='text-muted-foreground truncate font-mono text-[11px]'>
                {company.domain ?? loc}
              </span>
            )}
          </div>
        </div>
      );
    }
  },
  {
    id: 'why_now',
    header: 'Why Now & Verified Trigger',
    cell: ({ row }) => {
      const { activeWindow, recentSignals, signalCount } = row.original;
      const latest = recentSignals[0];
      return (
        <div className='max-w-[440px] min-w-[280px]'>
          <p className='text-foreground/90 line-clamp-2 text-xs leading-relaxed'>
            {activeWindow.whyNow}
          </p>
          {latest && (
            <>
              <div className='mt-1.5 flex flex-wrap items-center gap-1.5'>
                <span className='border-border bg-background text-secondary-foreground rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium'>
                  {formatShortMonospaceDate(latest.eventDate)}
                </span>
                {latest.signalType === 'fda_warning_letter' ? (
                  <WarningLetterRemediationPill
                    urgency={latest.warningMetadata?.remediationUrgency}
                  />
                ) : (
                  <span className='text-muted-foreground font-mono text-[10px] uppercase'>
                    {formatSignalLabel(latest.signalType)}
                  </span>
                )}
                <span className='text-muted-foreground/75 font-mono text-[10px]'>
                  · {signalCount} record{signalCount === 1 ? '' : 's'}
                </span>
              </div>
              {latest.signalType === 'fda_warning_letter' && (
                <WarningLetterDetails
                  meta={latest.warningMetadata}
                  sourceUrl={latest.sourceUrl}
                  compact
                />
              )}
            </>
          )}
        </div>
      );
    }
  },
  {
    id: 'window',
    header: 'Buying Window',
    cell: ({ row }) => {
      const { activeWindow } = row.original;
      const left = daysUntil(activeWindow.windowCloseDate);
      return (
        <div className='whitespace-nowrap'>
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${getStatusBadge(activeWindow.status)}`}
          >
            {activeWindow.status}
          </span>
          <p className='text-muted-foreground mt-1 font-mono text-[11px]'>
            {left > 0 ? `${left}d left` : 'Expired'} · closes{' '}
            {formatShortMonospaceDate(activeWindow.windowCloseDate)}
          </p>
        </div>
      );
    }
  },
  {
    id: 'confidence',
    header: 'Confidence',
    cell: ({ row }) => {
      const pct = Math.round(row.original.activeWindow.confidenceScore * 100);
      return (
        <div className='flex items-center gap-2'>
          <ConfidenceRadialRing pct={pct} />
          <span className='text-foreground font-mono text-xs font-semibold tabular-nums'>
            {pct}%
          </span>
        </div>
      );
    }
  },
  {
    id: 'buyers',
    header: 'Decision Makers',
    cell: ({ row }) => {
      const roles = row.original.activeWindow.decisionMakerRoles;
      return (
        <div className='flex max-w-[200px] flex-wrap gap-1'>
          {roles.slice(0, 2).map((role) => (
            <span
              key={role}
              className='bg-secondary text-secondary-foreground truncate rounded px-2 py-0.5 text-[11px]'
            >
              {role}
            </span>
          ))}
        </div>
      );
    }
  },
  {
    id: 'action',
    header: '',
    cell: ({ row }) => (
      <Link
        href={`/dashboard/prospects/${encodeURIComponent(row.original.company.id)}`}
        prefetch={true}
        className='border-border bg-card text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground inline-flex rounded-lg border px-2.5 py-1.5 font-mono text-xs font-medium whitespace-nowrap transition-colors'
      >
        Dossier →
      </Link>
    )
  }
];

export function ProspectsTable({ initialData, initialFilters }: ProspectsTableProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [filters, setFilters] = useState<ProspectsFilterState>(initialFilters);
  const [searchDraft, setSearchDraft] = useState(initialFilters.search);
  const [data, setData] = useState<ProspectsFeedResponse>(initialData);
  const [loading, setLoading] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFirstRender = useRef(true);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Focus prospects search with `/` keyboard shortcut
  useEffect(() => {
    function handleSlashShortcut(e: KeyboardEvent) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener('keydown', handleSlashShortcut);
    return () => window.removeEventListener('keydown', handleSlashShortcut);
  }, []);

  // Debounce text search before hitting SQLite / Postgres repository
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) =>
        prev.search === searchDraft ? prev : { ...prev, search: searchDraft, page: 1 }
      );
    }, 280);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  // Sync URL query params and fetch paginated slice with AbortController
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const qs = new URLSearchParams();
    if (filters.vertical !== 'all') qs.set('vertical', filters.vertical);
    if (filters.status !== 'all') qs.set('status', filters.status);
    if (filters.minConfidence > 0) qs.set('minConfidence', String(filters.minConfidence));
    if (filters.search.trim()) qs.set('search', filters.search.trim());
    if (filters.page > 1) qs.set('page', String(filters.page));
    const urlStr = qs.toString() ? `${pathname}?${qs.toString()}` : pathname;
    router.replace(urlStr, { scroll: false });

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchProspectsFeed(filters, controller.signal)
      .then((res) => setData(res))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load prospects.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [filters, pathname, router]);

  const table = useTable({
    features: prospectTableFeatures,
    data: data.items,
    columns: PROSPECTS_COLUMNS
  });

  const stats = data.stats;
  const hcStats = stats?.healthcare;

  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <WorkspaceNav
        rightSlot={
          <span className='text-muted-foreground font-mono text-[11px]'>
            {data.total.toLocaleString()} Healthcare windows
          </span>
        }
      />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        {/* Page Heading */}
        <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
          <div>
            <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
              MedTech &amp; BioPharma Buying-Window Graph
            </p>
            <h1 className='text-foreground mt-1 text-2xl font-semibold tracking-tight'>
              Active Healthcare Buying Windows
            </h1>
          </div>

          <Link
            href='/dashboard/backtest'
            className='border-border bg-card text-foreground hover:border-foreground/40 inline-flex w-fit items-center rounded-lg border px-3.5 py-2 font-mono text-xs font-medium'
          >
            Validate Lift With CRM CSV →
          </Link>
        </div>

        {/* First-Run 3-Step Onboarding Launchpad */}
        <div className='mt-6'>
          <OnboardingChecklist
            onQuickExport={async () => {
              setExportingCsv(true);
              await downloadProspectsCsv(
                {
                  q: filters.search,
                  status: filters.status,
                  minConfidence: filters.minConfidence
                },
                `${Math.min(500, data.total).toLocaleString()} Healthcare windows`
              );
              setExportingCsv(false);
            }}
          />
        </div>

        {/* Focused Single-Wedge Summary Strip */}
        {hcStats && (
          <div className='mt-6 grid gap-3 sm:grid-cols-3'>
            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Resolved Life-Sciences Accounts
              </p>
              <p className='text-foreground mt-1 font-mono text-2xl font-semibold tabular-nums'>
                {hcStats.companies.toLocaleString()}
              </p>
            </div>
            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Dated FDA &amp; Clinical Records
              </p>
              <p className='text-foreground mt-1 font-mono text-2xl font-semibold tabular-nums'>
                {hcStats.signals.toLocaleString()}
              </p>
            </div>
            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Open Buying Windows
              </p>
              <p className='text-signal-active mt-1 font-mono text-2xl font-semibold tabular-nums'>
                {hcStats.openWindows.toLocaleString()}
              </p>
            </div>
          </div>
        )}

        {/* Filter Toolbar */}
        <div className='glass-panel mt-5 flex flex-col gap-3 rounded-xl p-3.5 lg:flex-row lg:items-center lg:justify-between'>
          <div className='flex flex-1 flex-wrap items-center gap-2.5'>
            <div className='relative min-w-[220px] flex-1'>
              <input
                ref={searchInputRef}
                type='search'
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder='Search MedTech/BioPharma company, domain, FDA or trial trigger...'
                className='border-border bg-background text-foreground placeholder:text-muted-foreground/75 focus:border-primary focus:bg-card h-9 w-full rounded-lg border pr-9 pl-3 text-xs focus:outline-none'
              />
              <kbd className='border-border bg-card text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border px-1.5 py-0.5 font-mono text-[10px]'>
                /
              </kbd>
            </div>

            <select
              value={filters.status}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  status: e.target.value as WindowStatus | 'all',
                  page: 1
                }))
              }
              aria-label='Filter by window status'
              className='border-border bg-card text-foreground focus:border-primary h-9 rounded-lg border px-2.5 font-mono text-xs focus:outline-none'
            >
              <option value='all'>All Statuses</option>
              <option value='open'>Open</option>
              <option value='closing'>Closing Soon</option>
              <option value='closed'>Closed</option>
            </select>

            <select
              value={String(filters.minConfidence)}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  minConfidence: Number(e.target.value),
                  page: 1
                }))
              }
              aria-label='Minimum confidence'
              className='border-border bg-card text-foreground focus:border-primary h-9 rounded-lg border px-2.5 font-mono text-xs focus:outline-none'
            >
              <option value='0'>Any Confidence</option>
              <option value='0.7'>70%+ Confidence</option>
              <option value='0.8'>80%+ Confidence</option>
              <option value='0.85'>85%+ Confidence</option>
            </select>
          </div>

          <div className='flex items-center gap-2.5'>
            {(filters.status !== 'all' || filters.minConfidence > 0 || filters.search !== '') && (
              <button
                type='button'
                onClick={() => {
                  setSearchDraft('');
                  setFilters({
                    vertical: 'healthcare',
                    status: 'all',
                    minConfidence: 0,
                    search: '',
                    page: 1,
                    pageSize: filters.pageSize
                  });
                }}
                className='text-muted-foreground hover:text-foreground cursor-pointer font-mono text-xs'
              >
                Reset filters
              </button>
            )}
            <button
              type='button'
              disabled={exportingCsv}
              onClick={async () => {
                setExportingCsv(true);
                await downloadProspectsCsv(
                  {
                    q: filters.search,
                    status: filters.status,
                    minConfidence: filters.minConfidence
                  },
                  `${Math.min(500, data.total).toLocaleString()} Healthcare windows`
                );
                setExportingCsv(false);
              }}
              className='border-border bg-card text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 font-mono text-xs font-medium transition-colors disabled:opacity-50'
            >
              {exportingCsv ? 'Exporting CSV...' : 'Export CSV (Clay / HubSpot)'}
            </button>
          </div>
        </div>

        {error && (
          <div className='border-destructive/30 bg-destructive/10 text-destructive mt-4 rounded-xl border px-4 py-3 text-xs'>
            {error}
          </div>
        )}

        {/* TanStack Data Table */}
        <div className='border-border bg-card mt-4 overflow-hidden rounded-xl border'>
          <div className='overflow-x-auto'>
            <table className='w-full border-collapse text-left'>
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className='border-border bg-background text-muted-foreground border-b font-mono text-[10px] tracking-wider uppercase'
                  >
                    {headerGroup.headers.map((header) => (
                      <th key={header.id} className='px-4 py-3 font-medium'>
                        {header.isPlaceholder ? null : <FlexRender header={header} />}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>

              <tbody
                className={`divide-border/70 divide-y text-sm transition-opacity ${
                  loading ? 'opacity-50' : 'opacity-100'
                }`}
              >
                {table.getRowModel().rows.length > 0 ? (
                  table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className='bg-card hover:bg-muted/40 transition-colors'>
                      {row.getAllCells().map((cell) => (
                        <td key={cell.id} className='px-4 py-3.5 align-top'>
                          <FlexRender cell={cell} />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={PROSPECTS_COLUMNS.length}
                      className='text-muted-foreground px-6 py-12 text-center text-sm'
                    >
                      No buying windows match your current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Server-Side Pagination Footer */}
          <div className='border-border bg-background text-muted-foreground flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 font-mono text-xs tabular-nums'>
            <span>
              Page {data.page} of {data.totalPages} · {data.total.toLocaleString()} accounts
            </span>

            <div className='flex items-center gap-2'>
              <button
                type='button'
                disabled={data.page <= 1 || loading}
                onClick={() =>
                  setFilters((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))
                }
                className='border-border bg-card text-foreground hover:border-foreground/40 cursor-pointer rounded-lg border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40'
              >
                ← Prev
              </button>
              <button
                type='button'
                disabled={data.page >= data.totalPages || loading}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    page: Math.min(data.totalPages, prev.page + 1)
                  }))
                }
                className='border-border bg-card text-foreground hover:border-foreground/40 cursor-pointer rounded-lg border px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40'
              >
                Next →
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
