'use client';

import { type SubmitEvent, useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { Icons } from '@/components/icons';
import { buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import { prospectMutations } from '@/features/prospects/api/queries';
import type { LiveAuditResult } from '@/features/prospects/api/types';
import { cn } from '@/lib/utils';
import { ContactWindowGauge, SignalDateBadge } from './signal-badge';

interface BuyingWindowAuditProps {
  initialAudit: LiveAuditResult;
}

const QUICK_SAMPLE_DOMAINS = [
  'cardlewicktruck.com',
  'aldercoldstorage.com',
  'veritasprecision.io',
  'kestrelplastics.com'
];

const AUDIT_STATUS_LABEL: Record<LiveAuditResult['liveFetchStatus'], string> = {
  matched_registry: 'MATCHED REGISTRY ACCOUNT',
  verified_live: 'VERIFIED LIVE DOMAIN',
  synthesized_from_domain: 'DOMAIN PREVIEW AUDIT'
};

export function BuyingWindowAudit({ initialAudit }: BuyingWindowAuditProps) {
  const [urlInput, setUrlInput] = useState(initialAudit.normalizedDomain);
  const [audit, setAudit] = useState<LiveAuditResult>(initialAudit);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const auditMutation = useMutation({
    ...prospectMutations.auditUrl(),
    onSuccess: (data) => {
      setAudit(data);
      setErrorMessage(null);
    },
    onError: (err) => {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to run buying-window audit.');
    }
  });

  function handleAuditSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!urlInput.trim()) {
      setErrorMessage('Paste a company URL or domain such as cardlewicktruck.com.');
      return;
    }
    auditMutation.mutate(urlInput);
  }

  function handlePresetSelect(domain: string) {
    setUrlInput(domain);
    setErrorMessage(null);
    auditMutation.mutate(domain);
  }

  const dossierHref = audit.linkedProspectId
    ? `/dashboard/prospects/${audit.linkedProspectId}`
    : '/dashboard/prospects';

  return (
    <div className='mt-8 space-y-6'>
      <div className='space-y-3'>
        <form
          onSubmit={handleAuditSubmit}
          className='border-border bg-card focus-within:border-ring focus-within:ring-ring/15 flex flex-col gap-2 rounded-2xl border p-2 shadow-xs transition-all focus-within:ring-3 sm:flex-row sm:items-center'
        >
          <div className='flex min-w-0 flex-1 items-center gap-2.5 pl-2.5'>
            <Icons.globe className='text-muted-foreground size-4 shrink-0' />
            <Input
              id='company-url-audit-input'
              type='text'
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              aria-label='Paste your company URL'
              placeholder='Paste your company URL (e.g. cardlewicktruck.com)'
              className='h-10 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent'
            />
          </div>
          <div className='flex items-center gap-2'>
            <LoadingButton
              type='submit'
              size='lg'
              loading={auditMutation.isPending}
              loadingLabel='Running buying-window audit'
              className='h-10 w-full rounded-xl px-4 text-sm font-medium sm:w-auto'
            >
              <span>Audit buying window</span>
              <Icons.arrowRight className='size-4' />
            </LoadingButton>
          </div>
        </form>

        {errorMessage && (
          <div
            role='alert'
            className='border-destructive/30 bg-destructive/5 text-destructive flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs'
          >
            <Icons.alertCircle className='size-3.5 shrink-0' />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div className='flex flex-wrap items-center gap-1.5'>
            <span className='text-muted-foreground mr-1 font-mono text-[11px] uppercase tracking-wider'>
              Sample URLs:
            </span>
            {QUICK_SAMPLE_DOMAINS.map((domain) => {
              const active = audit.normalizedDomain === domain;
              return (
                <button
                  key={domain}
                  type='button'
                  onClick={() => handlePresetSelect(domain)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                  )}
                >
                  {domain}
                </button>
              );
            })}
          </div>

          <Link
            href='/dashboard/prospects'
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'h-8 rounded-full px-3.5 text-xs font-medium'
            )}
          >
            <span>Open /dashboard workspace</span>
            <Icons.arrowRight className='size-3.5' />
          </Link>
        </div>
      </div>

      {/* Live Audit Showcase Frame (matches Hero preview frame placement) */}
      <div className='border-border bg-card overflow-hidden rounded-2xl border shadow-sm'>
        <div className='border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-6'>
          <div className='flex items-center gap-2.5'>
            <span className='bg-signal-active size-2 rounded-full' />
            <span className='text-foreground font-mono text-xs font-medium'>
              LIVE BUYING-WINDOW AUDIT
            </span>
            <span className='text-muted-foreground hidden font-mono text-xs sm:inline'>
              / {audit.normalizedDomain}
            </span>
          </div>
          <span className='border-border bg-card text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-[10px] tracking-wider uppercase'>
            {AUDIT_STATUS_LABEL[audit.liveFetchStatus]}
          </span>
        </div>

        <div className='grid gap-6 p-5 sm:p-7 lg:grid-cols-12'>
          {/* Left summary + timeline gauge */}
          <div className='space-y-5 lg:col-span-7'>
            <div className='flex flex-wrap items-start justify-between gap-4'>
              <div className='flex items-start gap-3'>
                <div className='border-border bg-secondary flex size-10 shrink-0 items-center justify-center rounded-xl border'>
                  <Icons.building className='text-foreground size-5' />
                </div>
                <div>
                  <h2 className='font-serif text-2xl font-normal tracking-tight'>
                    {audit.companyName}
                  </h2>
                  <div className='text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs'>
                    <span className='font-mono'>{audit.normalizedDomain}</span>
                    <span>·</span>
                    <span>{audit.industry}</span>
                    <span>·</span>
                    <span>{audit.headquarters}</span>
                  </div>
                </div>
              </div>
            </div>

            {audit.liveSiteTitle && (
              <div className='border-border bg-muted/50 rounded-lg border px-3 py-2 text-xs'>
                <span className='text-muted-foreground font-mono uppercase'>Site title: </span>
                <span className='text-foreground font-medium'>{audit.liveSiteTitle}</span>
              </div>
            )}

            <div className='border-border bg-background/70 rounded-xl border p-4'>
              <ContactWindowGauge contactWindow={audit.contactWindow} compact />
            </div>

            <div className='border-border bg-muted/35 flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center'>
              <div className='space-y-1'>
                <p className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                  Recommended opener · {audit.primaryStakeholder.role}
                </p>
                <p className='text-foreground text-xs leading-relaxed'>
                  &ldquo;{audit.recommendedOpener}&rdquo;
                </p>
              </div>
              <Link
                href={dossierHref}
                className={cn(
                  buttonVariants({ variant: 'default', size: 'sm' }),
                  'shrink-0 rounded-lg px-3'
                )}
              >
                <span>Open dossier</span>
                <Icons.arrowRight className='size-3.5' />
              </Link>
            </div>
          </div>

          {/* Right monospace dated signal ledger */}
          <div className='border-border lg:border-l lg:pl-6 lg:col-span-5'>
            <div className='mb-3 flex items-center justify-between'>
              <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                Dated public-record sequence
              </span>
              <span className='text-muted-foreground font-mono text-[11px] tabular-nums'>
                {audit.signals.length} signals
              </span>
            </div>

            <div className='space-y-2.5'>
              {audit.signals.map((signal) => (
                <div
                  key={signal.id}
                  className='border-border bg-background/60 rounded-xl border p-3.5 transition-colors hover:bg-muted/40'
                >
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <SignalDateBadge dateLabel={signal.displayDate} category={signal.category} />
                  </div>
                  <p className='text-foreground mt-2 text-sm font-medium'>{signal.title}</p>
                  <p className='text-muted-foreground mt-0.5 text-xs leading-relaxed'>
                    {signal.summary}
                  </p>
                  <p className='text-foreground mt-1.5 text-xs font-medium'>{signal.implication}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
