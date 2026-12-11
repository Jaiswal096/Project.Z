'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';

const WORKFLOW_STEPS = [
  {
    id: 'company',
    stepNumber: '01',
    title: 'Knows your company',
    icon: 'globe' as const,
    description:
      'Reads your domain, product pages, and positioning docs so scoring mirrors who actually buys from you and why.',
    diagramTitle: 'Offer & ICP Extraction',
    items: [
      { label: 'What you sell', value: 'Industrial machine monitoring & uptime telemetry' },
      { label: 'Who buys', value: 'VP Operations, Plant Directors, Controls Leads' },
      {
        label: 'Best-fit accounts',
        value: 'Mid-size fabricators & cold-chain operators (50–500 staff)'
      }
    ]
  },
  {
    id: 'signals',
    stepNumber: '02',
    title: 'Connects the signals',
    icon: 'gitCommit' as const,
    description:
      'Python ingestion in pipeline/ normalizes municipal permits, SBA 7(a) loans, UCC liens, and U.S. customs manifests into a single date-ordered timeline.',
    diagramTitle: 'Chronological Filing Graph',
    items: [
      { label: '2026-10-04 · SBA 7(a)', value: '$2.4M Vineland annex expansion capital recorded' },
      {
        label: '2026-12-05 · US Customs',
        value: '18,400 kg press brake & fiber laser cleared port'
      },
      { label: '2026-12-07 · Permit', value: '2,000-amp electrical inspection signed off' }
    ]
  },
  {
    id: 'people',
    stepNumber: '03',
    title: 'Names the right people',
    icon: 'teams' as const,
    description:
      'Maps operational filings directly to the functional owner overseeing the new plant, line expansion, or fleet rollout.',
    diagramTitle: 'Buying Committee Mapping',
    items: [
      { label: 'Primary buyer', value: 'Dan Kowalski · VP of Plant Operations' },
      { label: 'Technical evaluator', value: 'Elena Morales · Director of Maintenance' },
      { label: 'Warm intro path', value: 'South Jersey Manufacturing Council board overlap' }
    ]
  },
  {
    id: 'campaign',
    stepNumber: '04',
    title: 'Launches the campaign',
    icon: 'send' as const,
    description:
      'Pushes ranked buying windows to your /dashboard Prospect Table with verifiable opener hooks anchored to public dates.',
    diagramTitle: 'Signal-Anchored Sequencing',
    items: [
      { label: 'Day 1 hook', value: 'References Dec 7 electrical sign-off & port arrival' },
      { label: 'Window score', value: '96 / 100 · Reach out now (202 days remaining)' },
      { label: 'Workspace sync', value: 'Live inside /dashboard/prospects' }
    ]
  }
];

const PUBLIC_RECORD_SOURCES = [
  {
    name: 'Municipal Permits',
    cadence: 'DAILY',
    scope: 'Electrical, mechanical & plant annex sign-offs'
  },
  {
    name: 'U.S. Customs Manifests',
    cadence: 'DAILY',
    scope: 'Containerized machinery, tooling & OEM imports'
  },
  {
    name: 'SBA 7(a) & UCC Filings',
    cadence: 'WEEKLY',
    scope: 'Equipment liens & expansion credit facilities'
  },
  {
    name: 'SEC Form D & 8-K',
    cadence: 'REAL-TIME',
    scope: 'Growth capex rounds & facility commitments'
  },
  {
    name: 'FMCSA & Fleet Registries',
    cadence: 'WEEKLY',
    scope: 'Power-unit additions & regional terminal permits'
  },
  {
    name: 'Workforce Telemetry',
    cadence: 'DAILY',
    scope: 'Second-shift openings & controls engineering hires'
  }
];

export function WorkflowPipelineSection() {
  const [selectedId, setSelectedId] = useState(WORKFLOW_STEPS[0].id);
  const currentStep = WORKFLOW_STEPS.find((s) => s.id === selectedId) ?? WORKFLOW_STEPS[0];

  return (
    <>
      {/* Public-record sources & benchmark strip (matching Clean trusted-teams grid) */}
      <section className='py-10 sm:py-14'>
        <div className='mb-8 text-center'>
          <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
            PUBLIC-RECORD COVERAGE
          </span>
          <h2 className='font-serif mt-2 text-3xl font-normal tracking-tight sm:text-4xl'>
            Every window backed by dated primary sources
          </h2>
        </div>

        <div className='grid gap-3 lg:grid-cols-12'>
          <div className='border-border bg-card flex flex-col justify-between rounded-2xl border p-6 shadow-xs lg:col-span-5'>
            <div className='space-y-3'>
              <span className='border-border bg-secondary text-secondary-foreground inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider'>
                WORKFLOW BENCHMARK · SAMPLE
              </span>
              <p className='text-foreground text-base leading-relaxed'>
                &ldquo;Timing outreach to municipal permit sign-offs and incoming equipment
                manifests cut cold discovery cycles from months to weeks.&rdquo;
              </p>
            </div>
            <div className='border-border mt-6 flex items-baseline justify-between border-t pt-4'>
              <div>
                <p className='font-serif text-3xl font-normal tracking-tight'>202 days</p>
                <p className='text-muted-foreground text-xs'>Median active buying window tracked</p>
              </div>
              <Link
                href='/dashboard/prospects'
                className='text-signal-info inline-flex items-center gap-1 text-xs font-medium hover:underline'
              >
                <span>See live accounts</span>
                <Icons.arrowRight className='size-3.5' />
              </Link>
            </div>
          </div>

          <div className='grid gap-3 sm:grid-cols-2 lg:col-span-7 lg:grid-cols-3'>
            {PUBLIC_RECORD_SOURCES.map((source) => (
              <div
                key={source.name}
                className='border-border bg-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs'
              >
                <div className='flex items-center justify-between gap-2'>
                  <span className='border-border bg-muted text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-wider'>
                    {source.cadence}
                  </span>
                </div>
                <div className='mt-4'>
                  <p className='text-foreground text-sm font-medium'>{source.name}</p>
                  <p className='text-muted-foreground mt-1 text-xs leading-snug'>{source.scope}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4-Step Interactive Workflow Showcase (matching Clean workflow-overview.png) */}
      <section id='workflow' className='scroll-mt-24 py-10 sm:py-14'>
        <div className='grid items-start gap-8 lg:grid-cols-12 lg:gap-12'>
          <div className='space-y-6 lg:col-span-6'>
            <div>
              <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                03 · SIGNAL TO SEQUENCE
              </span>
              <h2 className='font-serif mt-2 text-3xl leading-[1.12] font-normal tracking-tight sm:text-4xl'>
                From what you sell to closing best-fit customers.
              </h2>
            </div>

            <div className='border-border divide-border divide-y border-t border-b'>
              {WORKFLOW_STEPS.map((step) => {
                const Icon = Icons[step.icon];
                const isSelected = step.id === currentStep.id;
                return (
                  <button
                    key={step.id}
                    type='button'
                    onClick={() => setSelectedId(step.id)}
                    className='w-full py-4 text-left transition-colors'
                  >
                    <div className='flex items-center justify-between gap-3'>
                      <div className='flex items-center gap-3'>
                        <Icon
                          className={cn(
                            'size-4 shrink-0',
                            isSelected ? 'text-foreground' : 'text-muted-foreground'
                          )}
                        />
                        <span
                          className={cn(
                            'text-sm font-medium sm:text-base',
                            isSelected ? 'text-foreground' : 'text-muted-foreground'
                          )}
                        >
                          {step.title}
                        </span>
                      </div>
                      <span className='text-muted-foreground font-mono text-[11px]'>
                        {step.stepNumber}
                      </span>
                    </div>
                    {isSelected && (
                      <p className='text-muted-foreground mt-2.5 pl-7 text-xs leading-relaxed sm:text-sm'>
                        {step.description}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className='border-border editorial-dot-grid bg-muted/35 rounded-2xl border p-6 sm:p-8 lg:col-span-6'>
            <div className='border-border bg-card rounded-xl border p-5 shadow-xs'>
              <div className='border-border mb-4 flex items-center justify-between border-b pb-3'>
                <div className='flex items-center gap-2'>
                  <span className='border-border bg-secondary rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase'>
                    STAGE {currentStep.stepNumber}
                  </span>
                  <span className='text-foreground text-sm font-semibold'>
                    {currentStep.diagramTitle}
                  </span>
                </div>
                <Icons.shieldCheck className='text-signal-active size-4' />
              </div>

              <div className='space-y-3'>
                {currentStep.items.map((item) => (
                  <div
                    key={item.label}
                    className='border-border bg-background/70 flex flex-col gap-1 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4'
                  >
                    <span className='text-muted-foreground shrink-0 font-mono text-[11px] uppercase tracking-wider'>
                      {item.label}
                    </span>
                    <span className='text-foreground text-xs font-medium sm:text-right'>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pipeline & Daily Operational Digest (matching Slack outbound + pipeline/ reservation) */}
      <section id='pipeline' className='scroll-mt-24 py-10 sm:py-14'>
        <div className='grid gap-6 lg:grid-cols-12'>
          <div className='border-border bg-card rounded-2xl border p-6 shadow-xs sm:p-8 lg:col-span-7'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                04 · DAILY OPERATIONAL BRIEFING
              </span>
              <span className='border-signal-active/25 bg-signal-active-soft text-signal-active rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase'>
                08:30 AM SYNC
              </span>
            </div>

            <h3 className='font-serif mt-3 text-2xl font-normal tracking-tight sm:text-3xl'>
              Your outbound queue, anchored in public filings.
            </h3>

            <div className='border-border bg-muted/30 mt-5 space-y-3 rounded-xl border p-4'>
              <div className='flex items-center justify-between text-xs'>
                <span className='font-mono font-medium'>Today in Revenue Intel</span>
                <span className='text-muted-foreground font-mono text-[11px]'>
                  6 accounts · 4 active windows
                </span>
              </div>
              <div className='grid gap-2.5 sm:grid-cols-3'>
                <div className='border-border bg-card rounded-lg border p-3'>
                  <span className='text-muted-foreground font-mono text-[10px]'>08:30 AM</span>
                  <p className='text-foreground mt-1 text-xs font-medium'>New prospects scored</p>
                </div>
                <div className='border-border bg-card rounded-lg border p-3'>
                  <span className='text-muted-foreground font-mono text-[10px]'>09:05 AM</span>
                  <p className='text-foreground mt-1 text-xs font-medium'>Windows prioritized</p>
                </div>
                <div className='border-border bg-card rounded-lg border p-3'>
                  <span className='text-muted-foreground font-mono text-[10px]'>09:20 AM</span>
                  <p className='text-foreground mt-1 text-xs font-medium'>Dossiers ready in UI</p>
                </div>
              </div>
            </div>
          </div>

          <div className='border-border bg-card flex flex-col justify-between rounded-2xl border p-6 shadow-xs sm:p-8 lg:col-span-5'>
            <div className='space-y-3'>
              <div className='flex items-center gap-2'>
                <Icons.terminal className='text-foreground size-4' />
                <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
                  RESERVED FOLDER · PIPELINE/
                </span>
              </div>
              <h3 className='font-serif text-2xl font-normal tracking-tight'>
                Python public-record ingestion.
              </h3>
              <p className='text-muted-foreground text-xs leading-relaxed sm:text-sm'>
                The <code className='font-mono text-xs'>pipeline/</code> directory is reserved for
                Python scrapers and normalizers that ingest municipal permits, UCC filings, and U.S.
                customs manifests into the <code className='font-mono text-xs'>/dashboard</code>{' '}
                Prospect Table and Account Dossiers.
              </p>
            </div>

            <div className='border-border bg-muted/50 mt-5 space-y-1.5 rounded-xl border p-3.5 font-mono text-[11px]'>
              <div className='text-muted-foreground'>revenue-intel-app/pipeline/</div>
              <div className='text-foreground pl-3'>├─ ingest_permits.py (planned)</div>
              <div className='text-foreground pl-3'>├─ ingest_customs.py (planned)</div>
              <div className='text-foreground pl-3'>└─ score_windows.py (planned)</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
