import Link from 'next/link';
import { getRepository } from '@/lib/db/repository';
import type { ProspectListItem } from '@/lib/db/types';
import { LiveAuditBox } from '@/features/audit/components/live-audit-box';
import { SignalAccountCard } from '@/features/audit/components/signal-account-card';
import { GlassVisualBento } from '@/features/landing/components/glass-visual-bento';
import { SmoothScroll } from '@/components/smooth-scroll';
import { SiteFooter } from '@/components/site-footer';
import { BlurFade } from '@/components/ui/blur-fade';
import { WaitlistCard } from '@/features/waitlist/components/waitlist-card';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  let featuredProspects: ProspectListItem[] = [];
  let totalOpenWindows = 0;

  try {
    const repo = getRepository();
    const [liveStats, feed] = await Promise.all([
      repo.getVerticalStats(),
      repo.listProspects({ vertical: 'healthcare', status: 'open', page: 1, pageSize: 3 })
    ]);
    totalOpenWindows = liveStats.healthcare.openWindows;
    featuredProspects = feed.items;
  } catch (err) {
    console.error('[LandingPage] Repository unavailable:', err);
  }

  return (
    <SmoothScroll>
      <div
        data-surface='editorial-light'
        className='bg-background text-foreground selection:bg-primary selection:text-primary-foreground relative min-h-screen antialiased'
      >
        <div
          aria-hidden='true'
          className='bg-acrylic-noise pointer-events-none fixed inset-0 z-0 opacity-[0.025]'
        />

        {/* Minimal Glass Header */}
        <header className='border-border/70 bg-background/75 sticky top-0 z-30 border-b backdrop-blur-xl'>
          <div className='mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6'>
            <Link href='/' className='flex items-center gap-2.5'>
              <span className='bg-primary text-primary-foreground flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-semibold'>
                V
              </span>
              <span className='text-foreground text-sm font-semibold tracking-tight'>Vigil</span>
            </Link>

            <nav className='text-muted-foreground flex items-center gap-3.5 text-xs font-medium sm:gap-5'>
              <a href='#capabilities' className='hover:text-foreground hidden sm:inline'>
                Workflow
              </a>
              <Link href='/dashboard/watchers' className='hover:text-foreground'>
                Watchers
              </Link>
              <Link href='/dashboard/backtest' className='hover:text-foreground'>
                Backtester
              </Link>
              <Link
                href='/dashboard/prospects'
                className='border-primary bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition-colors'
              >
                Open Workspace
              </Link>
            </nav>
          </div>
        </header>

        <main>
          {/* Minimal Hero + Live 60s Domain Audit */}
          <section className='relative overflow-hidden'>
            <div
              aria-hidden='true'
              className='bg-ambient-mesh pointer-events-none absolute inset-0'
            />
            <div
              aria-hidden='true'
              className='bg-editorial-grid pointer-events-none absolute inset-0'
            />

            <div className='relative mx-auto max-w-6xl px-4 pt-14 pb-12 text-center sm:px-6 sm:pt-20 sm:pb-16'>
              <BlurFade
                delay={0.02}
                duration={0.36}
                offset={8}
                transition={{ duration: 0.36, delay: 0.02, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className='glass-card text-secondary-foreground inline-flex items-center gap-2 rounded-full px-3.5 py-1 font-mono text-[11px]'>
                  <span className='bg-signal-active size-1.5 rounded-full' />
                  <span>Live Operational Buying Windows</span>
                </div>
              </BlurFade>

              <BlurFade
                delay={0.08}
                duration={0.4}
                offset={10}
                transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              >
                <h1 className='text-foreground mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-[-0.03em] sm:text-6xl sm:leading-[1.06]'>
                  Catch enterprise budgets{' '}
                  <span className='font-serif font-normal italic'>before RFPs drop.</span>
                </h1>
              </BlurFade>

              <BlurFade
                delay={0.14}
                duration={0.4}
                offset={10}
                transition={{ duration: 0.4, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              >
                <p className='text-muted-foreground mx-auto mt-4 max-w-xl text-base leading-relaxed sm:text-lg'>
                  Verified buying windows from public filings — starting with MedTech &amp;
                  BioPharma.
                </p>
              </BlurFade>

              <BlurFade
                delay={0.2}
                duration={0.42}
                offset={12}
                transition={{ duration: 0.42, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <LiveAuditBox />
              </BlurFade>
            </div>
          </section>

          {/* 3-Card Frosted-Glass Workflow Bento */}
          <GlassVisualBento />

          {/* Live Open Windows Preview */}
          {featuredProspects.length > 0 && (
            <section id='live-windows' className='mx-auto max-w-6xl px-4 pb-12 sm:px-6 sm:pb-16'>
              <div className='flex flex-col justify-between gap-2 sm:flex-row sm:items-end'>
                <div>
                  <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                    Live Registry Feed
                  </p>
                  <h2 className='text-foreground mt-1 text-xl font-semibold tracking-tight sm:text-2xl'>
                    Active MedTech &amp; BioPharma Windows
                  </h2>
                </div>

                <Link
                  href='/dashboard/prospects?vertical=healthcare'
                  className='text-foreground inline-flex shrink-0 items-center font-mono text-xs font-medium hover:underline'
                >
                  Explore {totalOpenWindows.toLocaleString()} open windows →
                </Link>
              </div>

              <div className='mt-6 grid gap-5 md:grid-cols-3'>
                {featuredProspects.map((item, idx) => (
                  <SignalAccountCard key={item.company.id} item={item} rank={idx + 1} />
                ))}
              </div>
            </section>
          )}

          {/* Compact Horizontal Design Partner Waitlist Bar */}
          <section className='mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20'>
            <WaitlistCard sourcePage='/' />
          </section>
        </main>

        <SiteFooter />
      </div>
    </SmoothScroll>
  );
}
