'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { buttonVariants } from '@/components/ui/button';
import type { ProspectAccount } from '@/features/prospects/api/types';
import { cn } from '@/lib/utils';
import { ContactWindowGauge, SignalDateBadge } from './signal-badge';

interface DossierShowcaseSectionProps {
  sampleAccount: ProspectAccount;
}

type DossierTab = 'overview' | 'signals' | 'engagement';

export function DossierShowcaseSection({ sampleAccount }: DossierShowcaseSectionProps) {
  const [activeTab, setActiveTab] = useState<DossierTab>('overview');

  return (
    <section id='dossiers' className='scroll-mt-24 py-10 sm:py-14'>
      <div className='grid items-center gap-8 lg:grid-cols-12 lg:gap-12'>
        {/* Left interactive light-mode Account Dossier mockup */}
        <div className='border-border bg-muted/40 rounded-2xl border p-3 sm:p-4 lg:col-span-7'>
          <div className='border-border bg-card overflow-hidden rounded-xl border shadow-xs'>
            {/* Mini workspace header */}
            <div className='border-border bg-muted/35 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5'>
              <div className='flex items-center gap-4'>
                <div className='border-border bg-card flex size-6 items-center justify-center rounded-md border'>
                  <Icons.gitCommit className='text-foreground size-3.5' />
                </div>
                <nav aria-label='Dossier preview navigation' className='flex items-center gap-3'>
                  <span className='text-muted-foreground text-xs'>Home</span>
                  <span className='text-muted-foreground text-xs'>Tasks</span>
                  <span className='text-foreground border-border bg-card rounded-md border px-2 py-0.5 text-xs font-medium'>
                    Prospects
                  </span>
                  <span className='text-muted-foreground hidden text-xs sm:inline'>Insights</span>
                </nav>
              </div>
              <span className='border-signal-active/25 bg-signal-active-soft text-signal-active rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider'>
                Sample Dossier
              </span>
            </div>

            {/* Inner 2-column dossier body matching Clean account-dossier.png */}
            <div className='grid md:grid-cols-12'>
              {/* Left account identity rail */}
              <div className='border-border space-y-4 border-b p-4 md:col-span-5 md:border-r md:border-b-0'>
                <div className='flex items-start gap-2.5'>
                  <div className='border-border bg-secondary flex size-9 shrink-0 items-center justify-center rounded-lg border'>
                    <Icons.truck className='text-foreground size-4' />
                  </div>
                  <div className='min-w-0'>
                    <h3 className='font-serif text-lg leading-tight font-normal'>
                      {sampleAccount.companyName}
                    </h3>
                    <p className='text-muted-foreground mt-1 text-xs leading-snug'>
                      {sampleAccount.tagline}
                    </p>
                    <span className='border-border bg-secondary text-secondary-foreground mt-2 inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider'>
                      {sampleAccount.status}
                    </span>
                  </div>
                </div>

                <div className='border-border grid grid-cols-4 gap-1.5 border-t border-b py-2.5'>
                  {[Icons.mail, Icons.post, Icons.globe, Icons.target].map((ActionIcon, idx) => (
                    <div
                      key={idx}
                      className='border-border bg-muted/40 flex h-7 items-center justify-center rounded-md border'
                    >
                      <ActionIcon className='text-muted-foreground size-3.5' />
                    </div>
                  ))}
                </div>

                <dl className='space-y-2.5 text-xs'>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>Company</dt>
                    <dd className='text-foreground text-right font-medium'>
                      {sampleAccount.companyName}
                    </dd>
                  </div>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>Domain</dt>
                    <dd className='text-foreground text-right font-mono text-[11px]'>
                      {sampleAccount.domain}
                    </dd>
                  </div>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>Industry</dt>
                    <dd className='text-foreground text-right font-medium'>
                      {sampleAccount.industry}
                    </dd>
                  </div>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>Staff range</dt>
                    <dd className='text-foreground text-right font-mono text-[11px]'>
                      {sampleAccount.staffRange}
                    </dd>
                  </div>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>HQ</dt>
                    <dd className='text-foreground text-right font-medium'>
                      {sampleAccount.headquarters}
                    </dd>
                  </div>
                  <div className='flex items-baseline justify-between gap-2'>
                    <dt className='text-muted-foreground'>Sources</dt>
                    <dd className='text-foreground text-right font-mono text-[11px]'>
                      ({sampleAccount.sourceCount}) verified feeds
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Right dossier tabs */}
              <div className='p-4 md:col-span-7'>
                <div className='border-border mb-4 flex items-center gap-4 border-b'>
                  {(['overview', 'signals', 'engagement'] as const).map((tab) => (
                    <button
                      key={tab}
                      type='button'
                      onClick={() => setActiveTab(tab)}
                      className={cn(
                        'border-b-2 pb-2 text-xs font-medium capitalize transition-colors',
                        activeTab === tab
                          ? 'border-primary text-foreground'
                          : 'text-muted-foreground hover:text-foreground border-transparent'
                      )}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {activeTab === 'overview' && (
                  <div className='space-y-5'>
                    <div className='border-border bg-muted/25 rounded-xl border p-3.5'>
                      <p className='text-foreground mb-2 text-xs font-semibold'>Contact window</p>
                      <ContactWindowGauge contactWindow={sampleAccount.contactWindow} compact />
                    </div>

                    <div className='space-y-3'>
                      <p className='text-foreground text-xs font-semibold'>Evidence</p>
                      {sampleAccount.signals.slice(0, 2).map((signal) => (
                        <div
                          key={signal.id}
                          className='border-border bg-background/60 rounded-xl border p-3'
                        >
                          <div className='flex flex-wrap items-center justify-between gap-2'>
                            <span className='text-foreground text-xs font-semibold'>
                              {signal.title}
                            </span>
                            <span className='text-muted-foreground font-mono text-[11px]'>
                              {signal.displayDate}
                            </span>
                          </div>
                          <p className='text-muted-foreground mt-1 text-xs leading-relaxed'>
                            {signal.summary}
                          </p>
                          <p className='text-foreground mt-1 text-xs font-medium'>
                            {signal.implication}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === 'signals' && (
                  <div className='space-y-2.5'>
                    {sampleAccount.signals.map((signal) => (
                      <div
                        key={signal.id}
                        className='border-border bg-background/60 rounded-xl border p-3'
                      >
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                          <SignalDateBadge
                            dateLabel={signal.displayDate}
                            category={signal.category}
                          />
                          <span className='text-muted-foreground font-mono text-[10px]'>
                            {signal.source}
                          </span>
                        </div>
                        <p className='text-foreground mt-2 text-xs font-semibold'>{signal.title}</p>
                        <p className='text-muted-foreground mt-0.5 text-xs'>{signal.summary}</p>
                      </div>
                    ))}
                  </div>
                )}

                {activeTab === 'engagement' && (
                  <div className='space-y-3'>
                    {sampleAccount.stakeholders.map((person) => (
                      <div
                        key={person.name}
                        className='border-border bg-background/60 rounded-xl border p-3'
                      >
                        <div className='flex items-center justify-between gap-2'>
                          <p className='text-foreground text-xs font-semibold'>{person.name}</p>
                          <span className='border-border bg-secondary rounded-md border px-2 py-0.5 font-mono text-[10px]'>
                            {person.department}
                          </span>
                        </div>
                        <p className='text-muted-foreground text-xs'>{person.role}</p>
                        <p className='text-foreground mt-1.5 text-xs'>{person.outreachHook}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right editorial description column */}
        <div className='space-y-5 lg:col-span-5'>
          <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
            02 · ACCOUNT DOSSIERS
          </span>
          <h2 className='font-serif text-3xl leading-[1.12] font-normal tracking-tight sm:text-4xl'>
            See the company behind every prospect.
          </h2>
          <p className='text-muted-foreground text-sm leading-relaxed sm:text-base'>
            Example account:{' '}
            <span className='text-foreground font-medium'>Cardlewick Truck Body Co.</span> is
            fictional. Open its full dossier inside{' '}
            <code className='font-mono text-xs'>/dashboard</code> to inspect the dated records
            behind the buying window, who signs off, and how to open the thread.
          </p>
          <div className='flex flex-wrap items-center gap-3'>
            <Link
              href='/dashboard/prospects/1'
              className={cn(buttonVariants({ variant: 'default' }), 'rounded-full px-5 text-xs')}
            >
              <span>Open Account Dossier</span>
              <Icons.arrowRight className='size-3.5' />
            </Link>
            <Link
              href='/dashboard/prospects'
              className='text-signal-info inline-flex items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline'
            >
              <span>View full Prospect Table</span>
              <Icons.chevronRight className='size-3.5' />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
