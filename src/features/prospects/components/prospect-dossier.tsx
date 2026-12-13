'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSuspenseQuery } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { Icons } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContactWindowGauge, SignalDateBadge } from '@/features/landing/components/signal-badge';
import { cn } from '@/lib/utils';
import { prospectQueries } from '../api/queries';

interface ProspectDossierProps {
  prospectId: number;
}

type DossierViewTab = 'overview' | 'signals' | 'stakeholders';

export function ProspectDossier({ prospectId }: ProspectDossierProps) {
  const { data } = useSuspenseQuery(prospectQueries.detail(prospectId));
  const [activeTab, setActiveTab] = useState<DossierViewTab>('overview');

  if (!data?.success || !data?.prospect) {
    notFound();
  }

  const account = data.prospect;

  return (
    <div className='space-y-6'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <Link
          href='/dashboard/prospects'
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1.5')}
        >
          <Icons.chevronLeft className='size-4' />
          <span>Back to Prospects</span>
        </Link>
        <div className='flex items-center gap-2'>
          {account.isSample && (
            <Badge variant='outline' className='font-mono text-[11px] uppercase'>
              Sample Dossier
            </Badge>
          )}
          <Badge variant='secondary' className='font-mono text-[11px] tabular-nums'>
            Window Score {account.score}/100
          </Badge>
        </div>
      </div>

      <div className='grid gap-6 lg:grid-cols-12'>
        {/* Left account metadata rail */}
        <Card className='lg:col-span-4'>
          <CardHeader className='space-y-3'>
            <div className='flex items-start gap-3'>
              <div className='border-border bg-secondary flex size-11 shrink-0 items-center justify-center rounded-xl border'>
                <Icons.building className='size-5' />
              </div>
              <div className='min-w-0 space-y-1'>
                <CardTitle className='text-xl leading-tight'>{account.companyName}</CardTitle>
                <CardDescription>{account.tagline}</CardDescription>
              </div>
            </div>
            <div className='flex flex-wrap gap-2'>
              <Badge variant='default' className='font-mono text-[11px]'>
                {account.status}
              </Badge>
              <Badge variant='outline' className='font-mono text-[11px]'>
                {account.domain}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className='space-y-4'>
            <dl className='border-border divide-border divide-y border-t text-sm'>
              <div className='flex items-center justify-between gap-3 py-2.5'>
                <dt className='text-muted-foreground text-xs'>Industry</dt>
                <dd className='text-right text-xs font-medium'>{account.industry}</dd>
              </div>
              <div className='flex items-center justify-between gap-3 py-2.5'>
                <dt className='text-muted-foreground text-xs'>Staff count</dt>
                <dd className='font-mono text-xs'>{account.staffRange}</dd>
              </div>
              <div className='flex items-center justify-between gap-3 py-2.5'>
                <dt className='text-muted-foreground text-xs'>Headquarters</dt>
                <dd className='text-right text-xs font-medium'>{account.headquarters}</dd>
              </div>
              <div className='flex items-center justify-between gap-3 py-2.5'>
                <dt className='text-muted-foreground text-xs'>Public sources</dt>
                <dd className='font-mono text-xs'>{account.sourceCount} active feeds</dd>
              </div>
            </dl>

            <div className='border-border bg-muted/40 space-y-1.5 rounded-xl border p-3.5'>
              <p className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                Recommended outreach opener
              </p>
              <p className='text-foreground text-xs leading-relaxed'>
                &ldquo;{account.recommendedOpener}&rdquo;
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Right contact window + evidence tabs */}
        <Card className='lg:col-span-8'>
          <CardHeader className='border-b pb-0'>
            <div className='flex items-center gap-6'>
              {(['overview', 'signals', 'stakeholders'] as const).map((tab) => (
                <button
                  key={tab}
                  type='button'
                  onClick={() => setActiveTab(tab)}
                  className={cn(
                    'border-b-2 pb-3 text-sm font-medium capitalize transition-colors',
                    activeTab === tab
                      ? 'border-primary text-foreground'
                      : 'text-muted-foreground hover:text-foreground border-transparent'
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className='pt-6'>
            {activeTab === 'overview' && (
              <div className='space-y-6'>
                <div className='border-border bg-muted/25 rounded-xl border p-4'>
                  <h3 className='mb-3 text-sm font-semibold'>Contact window</h3>
                  <ContactWindowGauge contactWindow={account.contactWindow} />
                </div>

                <div className='space-y-3'>
                  <h3 className='text-sm font-semibold'>Evidence</h3>
                  {account.signals.map((signal) => (
                    <div
                      key={signal.id}
                      className='border-border bg-background/60 space-y-2 rounded-xl border p-4'
                    >
                      <div className='flex flex-wrap items-center justify-between gap-2'>
                        <SignalDateBadge
                          dateLabel={signal.displayDate}
                          category={signal.category}
                        />
                        <span className='text-muted-foreground font-mono text-xs'>
                          {signal.source}
                        </span>
                      </div>
                      <p className='text-sm font-semibold'>{signal.title}</p>
                      <p className='text-muted-foreground text-xs leading-relaxed'>
                        {signal.summary}
                      </p>
                      <p className='text-foreground text-xs font-medium'>{signal.implication}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'signals' && (
              <div className='space-y-3'>
                {account.signals.map((signal) => (
                  <div
                    key={signal.id}
                    className='border-border flex flex-col gap-2 rounded-xl border p-4'
                  >
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <SignalDateBadge dateLabel={signal.displayDate} category={signal.category} />
                      <span className='text-muted-foreground font-mono text-xs'>
                        {signal.date} · {signal.source}
                      </span>
                    </div>
                    <p className='text-sm font-semibold'>{signal.title}</p>
                    <p className='text-muted-foreground text-xs leading-relaxed'>
                      {signal.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'stakeholders' && (
              <div className='space-y-3'>
                {account.stakeholders.map((person) => (
                  <div
                    key={person.name}
                    className='border-border bg-background/60 space-y-2 rounded-xl border p-4'
                  >
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <div>
                        <p className='text-sm font-semibold'>{person.name}</p>
                        <p className='text-muted-foreground text-xs'>{person.role}</p>
                      </div>
                      <Badge variant='outline' className='font-mono text-[11px]'>
                        {person.department}
                      </Badge>
                    </div>
                    <p className='text-muted-foreground text-xs'>
                      <span className='text-foreground font-medium'>Intro path: </span>
                      {person.introPath}
                    </p>
                    <p className='text-foreground text-xs'>
                      <span className='font-medium'>Outreach hook: </span>
                      {person.outreachHook}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
