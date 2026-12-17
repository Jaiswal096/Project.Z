import Link from 'next/link';
import { getRepository } from '@/lib/db/repository';
import type { ProspectListItem, Vertical } from '@/lib/db/types';
import { LiveAuditBox } from '@/features/audit/components/live-audit-box';
import { SignalAccountCard } from '@/features/audit/components/signal-account-card';
import { VERTICAL_LABELS } from '@/features/audit/types';
import { SmoothScroll } from '@/components/smooth-scroll';
import { BlurFade } from '@/components/ui/blur-fade';
import { NumberTicker } from '@/components/ui/number-ticker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VERTICAL_DESCRIPTIONS: Record<Vertical, { records: string; buyers: string }> = {
  healthcare: {
    records: 'openFDA 510(k) & De Novo clearances, ClinicalTrials.gov Phase 2/3 transitions',
    buyers: 'VP Quality, Clinical Ops, MedTech Supply Chain & eClinical buyers'
  },
  tech_infra: {
    records: 'GitHub org IaC/SecOps/MCP commits, live DNS TXT/SSO stacks, Trust Center CNAMEs',
    buyers: 'CISOs, VPs of Engineering, DevSecOps & Cloud Platform leads'
  },
  public_infra: {
    records: 'USASpending $1M+ federal prime awards, UEI-resolved contractors & capex timelines',
    buyers: 'Program Directors, Operations VPs, Construction & Industrial CFOs'
  }
};

export default async function LandingPage() {
  let stats: Record<Vertical, { companies: number; openWindows: number; signals: number }> = {
    healthcare: { companies: 0, openWindows: 0, signals: 0 },
    tech_infra: { companies: 0, openWindows: 0, signals: 0 },
    public_infra: { companies: 0, openWindows: 0, signals: 0 }
  };
  let featuredProspects: ProspectListItem[] = [];

  try {
    const repo = getRepository();
    const [liveStats, feed] = await Promise.all([
      repo.getVerticalStats(),
      repo.listProspects({ status: 'open', page: 1, pageSize: 3 })
    ]);
    stats = liveStats;
    featuredProspects = feed.items;
  } catch (err) {
    console.error('[LandingPage] Repository unavailable:', err);
  }

  const totalCompanies = Object.values(stats).reduce((sum, v) => sum + v.companies, 0);
  const totalSignals = Object.values(stats).reduce((sum, v) => sum + v.signals, 0);
  const totalOpenWindows = Object.values(stats).reduce((sum, v) => sum + v.openWindows, 0);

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
        {/* Top Editorial Navigation */}
        <header className='border-border/70 bg-background/80 sticky top-0 z-30 border-b backdrop-blur-xl'>
          <div className='mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6'>
            <Link href='/' className='flex items-center gap-2.5'>
              <span className='bg-primary text-primary-foreground flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-semibold'>
                S
              </span>
              <span className='text-foreground text-sm font-semibold tracking-tight'>
                SignalLedger
              </span>
              <span className='border-border bg-card text-muted-foreground hidden rounded border px-1.5 py-0.5 font-mono text-[10px] sm:inline-block'>
                VERIFIED REVENUE INTEL
              </span>
            </Link>

            <nav className='text-muted-foreground flex items-center gap-3.5 text-xs font-medium sm:gap-5'>
              <a href='#live-windows' className='hover:text-foreground hidden sm:inline'>
                Live Windows
              </a>
              <a href='#verticals' className='hover:text-foreground hidden sm:inline'>
                Verticals
              </a>
              <Link href='/dashboard/watchers' className='hover:text-foreground'>
                BYOS Watchers
              </Link>
              <Link href='/dashboard/backtest' className='hover:text-foreground'>
                CRM Backtester
              </Link>
              <Link
                href='/dashboard/integrations'
                className='hover:text-foreground hidden md:inline'
              >
                Slack &amp; MCP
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
          {/* Hero Section + Live 60-Second PLG Audit */}
          <section className='relative overflow-hidden'>
            {/* Architectural dot/hairline grid + soft radial GPU blooms for liquid-glass refraction */}
            <div
              aria-hidden='true'
              className='bg-editorial-grid pointer-events-none absolute inset-0'
            />
            <div
              aria-hidden='true'
              className='bg-hero-bloom-warm pointer-events-none absolute -top-24 left-1/4 h-[380px] w-[480px] -translate-x-1/2 rounded-full blur-3xl'
            />
            <div
              aria-hidden='true'
              className='bg-hero-bloom-emerald pointer-events-none absolute top-10 right-1/5 h-[360px] w-[460px] translate-x-1/4 rounded-full blur-3xl'
            />

            <div className='relative mx-auto max-w-6xl px-4 pt-14 pb-16 text-center sm:px-6 sm:pt-20'>
              <BlurFade
                delay={0.02}
                duration={0.38}
                offset={8}
                transition={{ duration: 0.38, delay: 0.02, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className='glass-card text-secondary-foreground inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[11px] tabular-nums'>
                  <span className='bg-signal-active size-1.5 rounded-full' />
                  <span>
                    {totalSignals.toLocaleString()} verified public records ·{' '}
                    {totalOpenWindows.toLocaleString()} open buying windows · FastMCP ready
                  </span>
                </div>
              </BlurFade>

              <BlurFade
                delay={0.08}
                duration={0.42}
                offset={10}
                transition={{ duration: 0.42, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              >
                <h1 className='text-foreground mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-[-0.03em] sm:text-6xl sm:leading-[1.06]'>
                  Know which accounts are{' '}
                  <span className='font-serif font-normal italic'>about to buy.</span>
                </h1>
              </BlurFade>

              <BlurFade
                delay={0.14}
                duration={0.42}
                offset={10}
                transition={{ duration: 0.42, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              >
                <p className='text-muted-foreground mx-auto mt-5 max-w-2xl text-base leading-relaxed sm:text-lg'>
                  We chain dated operational records—FDA clearances, Phase 3 trials, federal
                  contract awards, GitHub infra commits, and live DNS security shifts—into
                  backtested buying windows with auditable reasoning traces.
                </p>
              </BlurFade>

              {/* Working PLG Wedge: Paste any company URL */}
              <BlurFade
                delay={0.2}
                duration={0.44}
                offset={12}
                transition={{ duration: 0.44, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <LiveAuditBox />
              </BlurFade>
            </div>
          </section>

          {/* Live Telemetry Bar */}
          <section className='border-border bg-card border-y'>
            <div className='divide-border mx-auto grid max-w-6xl divide-y sm:grid-cols-4 sm:divide-x sm:divide-y-0'>
              <div className='px-6 py-5'>
                <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                  Resolved Entities
                </p>
                <p className='text-foreground mt-1 font-mono text-2xl font-semibold tabular-nums'>
                  <NumberTicker
                    value={totalCompanies}
                    className='text-foreground tracking-tight tabular-nums'
                  />
                </p>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  3-tier deterministic + fuzzy graph
                </p>
              </div>
              <div className='px-6 py-5'>
                <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                  Dated Records
                </p>
                <p className='text-foreground mt-1 font-mono text-2xl font-semibold tabular-nums'>
                  <NumberTicker
                    value={totalSignals}
                    delay={0.08}
                    className='text-foreground tracking-tight tabular-nums'
                  />
                </p>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  100% source_url &amp; SHA-256 verified
                </p>
              </div>
              <div className='px-6 py-5'>
                <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                  Active Buying Windows
                </p>
                <p className='text-foreground mt-1 font-mono text-2xl font-semibold'>
                  <NumberTicker
                    value={totalOpenWindows}
                    delay={0.16}
                    className='text-foreground tracking-tight'
                  />
                </p>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  Backed by stored reasoning traces
                </p>
              </div>
              <div className='px-6 py-5'>
                <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                  Agent Distribution
                </p>
                <p className='text-foreground mt-1 font-mono text-2xl font-semibold'>MCP + API</p>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  FastMCP server &amp; CRM lift backtester
                </p>
              </div>
            </div>
          </section>

          {/* Live Records Showcase ("Three records. One reason to buy.") */}
          <section id='live-windows' className='mx-auto max-w-6xl px-4 py-16 sm:px-6'>
            <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
              <div>
                <p className='text-muted-foreground font-mono text-xs font-medium tracking-wider uppercase'>
                  Live From Local Graph
                </p>
                <h2 className='text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl'>
                  Dated records. One verified reason to buy.
                </h2>
                <p className='text-muted-foreground mt-2 max-w-xl text-sm'>
                  Zero fictional demos. Every card below is pulled live from your SQLite repository
                  with direct links to FDA, ClinicalTrials.gov, USASpending, GitHub, and DNS
                  sources.
                </p>
              </div>

              <Link
                href='/dashboard/prospects'
                className='text-foreground inline-flex shrink-0 items-center font-mono text-xs font-medium hover:underline'
              >
                Explore all {totalOpenWindows} open windows →
              </Link>
            </div>

            {featuredProspects.length > 0 ? (
              <div className='mt-8 grid gap-5 md:grid-cols-3'>
                {featuredProspects.map((item, idx) => (
                  <SignalAccountCard key={item.company.id} item={item} rank={idx + 1} />
                ))}
              </div>
            ) : (
              <div className='border-border bg-card text-muted-foreground mt-8 rounded-xl border p-8 text-center text-sm'>
                No active buying windows in <code>data/local.db</code> yet. Run{' '}
                <code>pipeline/ingest.py</code> followed by <code>pipeline/engine.py</code>.
              </div>
            )}
          </section>

          {/* Three Deep Verticals Breakdown */}
          <section id='verticals' className='border-border bg-card border-t py-16'>
            <div className='mx-auto max-w-6xl px-4 sm:px-6'>
              <p className='text-muted-foreground font-mono text-xs font-medium tracking-wider uppercase'>
                Deep Domain Registries
              </p>
              <h2 className='text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl'>
                Built for the three highest-ACV operational markets.
              </h2>

              <div className='mt-8 grid gap-5 md:grid-cols-3'>
                {(['healthcare', 'tech_infra', 'public_infra'] as Vertical[]).map((vertical) => {
                  const vStats = stats[vertical];
                  const meta = VERTICAL_DESCRIPTIONS[vertical];
                  return (
                    <div
                      key={vertical}
                      className='border-border bg-background flex flex-col justify-between rounded-xl border p-5'
                    >
                      <div>
                        <div className='flex items-center justify-between'>
                          <h3 className='text-foreground text-base font-semibold tracking-tight'>
                            {VERTICAL_LABELS[vertical]}
                          </h3>
                          <span className='border-border bg-card text-secondary-foreground rounded border px-2 py-0.5 font-mono text-[11px]'>
                            {vStats.openWindows} open
                          </span>
                        </div>

                        <p className='text-muted-foreground mt-3 text-xs leading-relaxed'>
                          <span className='text-foreground font-medium'>Records tracked: </span>
                          {meta.records}.
                        </p>
                        <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
                          <span className='text-foreground font-medium'>Target buyers: </span>
                          {meta.buyers}.
                        </p>
                      </div>

                      <div className='border-border/80 text-muted-foreground mt-5 flex items-center justify-between border-t pt-3 font-mono text-[11px]'>
                        <span>
                          {vStats.companies} companies · {vStats.signals} signals
                        </span>
                        <Link
                          href={`/dashboard/prospects?vertical=${vertical}`}
                          className='text-foreground font-medium hover:underline'
                        >
                          Filter →
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Editorial Comparison Grid */}
          <section className='mx-auto max-w-6xl px-4 py-16 sm:px-6'>
            <div className='border-border bg-card overflow-hidden rounded-2xl border'>
              <div className='border-border border-b px-6 py-5'>
                <p className='text-muted-foreground font-mono text-xs tracking-wider uppercase'>
                  Why Record-Based + Backtested Wins
                </p>
                <h2 className='text-foreground mt-1 text-xl font-semibold tracking-tight'>
                  Built to outperform contact dumps and unverified AI narratives.
                </h2>
              </div>

              <div className='divide-border grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0'>
                <div className='p-6'>
                  <p className='text-muted-foreground/75 font-mono text-xs font-semibold tracking-wider uppercase'>
                    Legacy Databases (Apollo / ZoomInfo)
                  </p>
                  <ul className='text-muted-foreground mt-4 space-y-2.5 text-sm'>
                    <li>• Static rows filtered by headcount</li>
                    <li>• Commodity signals everyone scrapes</li>
                    <li>• Zero evidence on why budget is open now</li>
                    <li>• Generic cold emails with sub-3% replies</li>
                  </ul>
                </div>

                <div className='p-6'>
                  <p className='text-muted-foreground font-mono text-xs font-semibold tracking-wider uppercase'>
                    Demo-Gated Signal Tools
                  </p>
                  <ul className='text-muted-foreground mt-4 space-y-2.5 text-sm'>
                    <li>• Hidden behind manual onboarding calls</li>
                    <li>• No CRM historical lift backtesting</li>
                    <li>• Opaque LLM summaries without audit traces</li>
                    <li>• Narrow physical-only U.S. permit focus</li>
                  </ul>
                </div>

                <div className='bg-background p-6'>
                  <p className='text-foreground font-mono text-xs font-semibold tracking-wider uppercase'>
                    SignalLedger Engine
                  </p>
                  <ul className='text-foreground/90 mt-4 space-y-2.5 text-sm'>
                    <li>• Free 60-second live URL audit on page one</li>
                    <li>• Quantitative CRM backtester with lift &amp; LogReg weights</li>
                    <li>• Full reasoning traces + mandatory source_url links</li>
                    <li>• FastMCP server &amp; API native for AI sales agents</li>
                  </ul>
                </div>
              </div>
            </div>
          </section>
        </main>

        {/* Editorial Footer */}
        <footer className='border-border bg-card border-t'>
          <div className='text-muted-foreground mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs sm:flex-row sm:px-6'>
            <p className='font-mono'>
              SignalLedger · Local-first SQLite repository (Supabase-ready)
            </p>
            <div className='flex items-center gap-5 font-mono'>
              <Link href='/dashboard/prospects' className='hover:text-foreground'>
                Prospects
              </Link>
              <Link href='/dashboard/backtest' className='hover:text-foreground'>
                Backtester
              </Link>
              <Link
                href='/api/prospects?pageSize=5'
                prefetch={false}
                className='hover:text-foreground'
              >
                JSON API
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </SmoothScroll>
  );
}
