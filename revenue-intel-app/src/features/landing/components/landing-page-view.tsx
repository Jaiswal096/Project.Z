import Link from 'next/link';
import { Icons } from '@/components/icons';
import { buttonVariants } from '@/components/ui/button';
import type { LiveAuditResult, ProspectAccount } from '@/features/prospects/api/types';
import { cn } from '@/lib/utils';
import { BuyingWindowAudit } from './buying-window-audit';
import { DossierShowcaseSection } from './dossier-showcase-section';
import { SignalTimelineSection } from './signal-timeline-section';
import { WorkflowPipelineSection } from './workflow-pipeline-section';

interface LandingPageViewProps {
  initialAudit: LiveAuditResult;
  sampleAccount: ProspectAccount;
}

export function LandingPageView({ initialAudit, sampleAccount }: LandingPageViewProps) {
  return (
    <div
      data-surface='editorial-light'
      className='bg-background text-foreground min-h-screen antialiased'
    >
      {/* Top slim announcement strip matching Clean hero top banner */}
      <div className='border-border bg-secondary/70 border-b'>
        <div className='mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-2 px-4 py-2 text-xs'>
          <span className='border-border bg-card text-foreground rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider'>
            LIVE
          </span>
          <span className='text-muted-foreground'>
            Public-record signal ledger connects SBA loans, municipal permits, and U.S. customs
            manifests.
          </span>
          <Link
            href='/dashboard/prospects'
            className='text-foreground inline-flex items-center gap-1 font-medium underline underline-offset-4'
          >
            <span>Open Prospect Table</span>
            <Icons.arrowRight className='size-3' />
          </Link>
        </div>
      </div>

      {/* Floating centered pill navigation matching Clean header */}
      <header className='sticky top-4 z-40 mx-auto max-w-4xl px-4 pt-4'>
        <div className='border-border bg-card/95 flex items-center justify-between gap-3 rounded-full border px-3 py-1.5 shadow-xs backdrop-blur-md'>
          <nav aria-label='Landing sections' className='hidden items-center gap-4 pl-2 sm:flex'>
            <a
              href='#signals'
              className='text-muted-foreground hover:text-foreground text-xs font-medium transition-colors'
            >
              Signals
            </a>
            <a
              href='#dossiers'
              className='text-muted-foreground hover:text-foreground text-xs font-medium transition-colors'
            >
              Dossiers
            </a>
            <a
              href='#workflow'
              className='text-muted-foreground hover:text-foreground text-xs font-medium transition-colors'
            >
              Workflow
            </a>
            <a
              href='#pipeline'
              className='text-muted-foreground hover:text-foreground text-xs font-medium transition-colors'
            >
              Pipeline
            </a>
          </nav>

          <Link href='/' className='flex items-center gap-2 px-2'>
            <span className='border-border bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-full border'>
              <Icons.gitCommit className='size-3.5' />
            </span>
            <span className='font-serif text-lg tracking-tight'>Revenue Intel</span>
          </Link>

          <div className='flex items-center gap-1.5'>
            <Link
              href='/dashboard'
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'sm' }),
                'rounded-full px-3 text-xs'
              )}
            >
              Dashboard
            </Link>
            <a
              href='#audit'
              className={cn(
                buttonVariants({ variant: 'default', size: 'sm' }),
                'rounded-full px-3.5 text-xs'
              )}
            >
              <span>Audit URL</span>
              <Icons.arrowRight className='size-3.5' />
            </a>
          </div>
        </div>
      </header>

      <main className='mx-auto max-w-6xl px-4 sm:px-6 lg:px-8'>
        {/* Hero section + live buying-window audit input */}
        <section id='audit' className='pt-12 pb-10 sm:pt-16 sm:pb-14'>
          <div className='max-w-3xl space-y-5'>
            <div className='text-muted-foreground flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-wider'>
              <span className='text-foreground font-medium'>Public-Record Signal Ledger</span>
              <span aria-hidden className='text-border'>
                |
              </span>
              <span>SBA 7(a) · Municipal Permits · U.S. Customs · SEC</span>
            </div>

            <h1 className='font-serif text-4xl leading-[1.06] font-normal tracking-tight sm:text-5xl lg:text-[3.75rem]'>
              Know the moment they’re ready to buy
            </h1>

            <p className='text-muted-foreground max-w-2xl text-base leading-relaxed sm:text-lg'>
              Revenue Intel predicts when a company enters an active buying window. It connects
              operational filings like a facility loan, an electrical permit, or a machinery
              shipment—then shows your team who decides, why now, and how to approach them.
            </p>
          </div>

          <BuyingWindowAudit initialAudit={initialAudit} />
        </section>

        <SignalTimelineSection />

        <DossierShowcaseSection sampleAccount={sampleAccount} />

        <WorkflowPipelineSection />
      </main>

      <footer className='border-border mt-10 border-t'>
        <div className='mx-auto flex max-w-6xl flex-col justify-between gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:px-6 lg:px-8'>
          <div className='flex items-center gap-2'>
            <span className='font-serif text-base'>Revenue Intel</span>
            <span className='text-muted-foreground font-mono text-[11px]'>
              · Light editorial surface · Zero synthetic gradients
            </span>
          </div>
          <div className='text-muted-foreground flex flex-wrap items-center gap-5'>
            <a href='#audit' className='hover:text-foreground'>
              URL Audit
            </a>
            <a href='#signals' className='hover:text-foreground'>
              Signal Timeline
            </a>
            <a href='#dossiers' className='hover:text-foreground'>
              Account Dossiers
            </a>
            <Link
              href='/dashboard/prospects'
              className='text-foreground font-medium hover:underline'
            >
              Prospect Workspace →
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
