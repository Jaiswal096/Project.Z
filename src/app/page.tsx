import Link from 'next/link';
import { getRepository } from '@/lib/db/repository';
import type { ProspectListItem, Vertical } from '@/lib/db/types';
import { LiveAuditBox } from '@/features/audit/components/live-audit-box';
import { SignalAccountCard } from '@/features/audit/components/signal-account-card';
import { SmoothScroll } from '@/components/smooth-scroll';
import { SiteFooter } from '@/components/site-footer';
import { BlurFade } from '@/components/ui/blur-fade';
import { WaitlistCard } from '@/features/waitlist/components/waitlist-card';
import { NumberTicker } from '@/components/ui/number-ticker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEALTHCARE_PILLARS = [
  {
    title: 'FDA Clearances & PMA',
    badge: '510(k) · De Novo · PMA',
    records: 'openFDA 510(k) clearances, De Novo grants, and Class III PMA approvals & supplements',
    buyers: 'VP Quality & Regulatory, VP Manufacturing, ERP & MedTech Supply Chain leads'
  },
  {
    title: 'Phase 2 & 3 Industry Trials',
    badge: 'ClinicalTrials.gov v2',
    records: 'Commercial interventional Phase 2 & Phase 3 trials (Recruiting / Active)',
    buyers: 'VP Clinical Operations, Head of Biometrics, CRO & eClinical platform buyers'
  },
  {
    title: 'Recalls & CGMP Displacement',
    badge: 'Class I/II Enforcement',
    records: 'openFDA device & drug recalls, CGMP enforcement actions, and MedWatch alerts',
    buyers: 'Head of CAPA / Compliance, QA Remediation & competing commercial teams'
  }
] as const;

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
      repo.listProspects({ vertical: 'healthcare', status: 'open', page: 1, pageSize: 3 })
    ]);
    stats = liveStats;
    featuredProspects = feed.items;
  } catch (err) {
    console.error('[LandingPage] Repository unavailable:', err);
  }

  const hcStats = stats.healthcare;
  const totalCompanies = hcStats.companies;
  const totalSignals = hcStats.signals;
  const totalOpenWindows = hcStats.openWindows;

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
                MEDTECH &amp; BIOPHARMA INTEL
              </span>
            </Link>

            <nav className='text-muted-foreground flex items-center gap-3.5 text-xs font-medium sm:gap-5'>
              <a href='#live-windows' className='hover:text-foreground hidden sm:inline'>
                Live Windows
              </a>
              <a href='#verticals' className='hover:text-foreground hidden sm:inline'>
                Registries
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
                    {totalSignals.toLocaleString()} verified FDA &amp; clinical records ·{' '}
                    {totalOpenWindows.toLocaleString()} open Healthcare buying windows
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
                  Know which life-sciences accounts are{' '}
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
                  Built for MedTech, BioPharma, CRO, and eClinical commercial teams. We chain dated
                  FDA 510(k) clearances, PMA approvals, Class I/II recalls, and Phase 2/3 clinical
                  trials into backtested buying windows with auditable reasoning traces.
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
                  3-tier entity resolution graph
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
                  100% primary-source &amp; SHA-256 verified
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
                  Revenue Workflow Sync
                </p>
                <p className='text-foreground mt-1 font-mono text-2xl font-semibold'>AI + API</p>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  Agent connectors &amp; CRM lift backtester
                </p>
              </div>
            </div>
          </section>

          {/* Live Records Showcase ("Three records. One reason to buy.") */}
          <section id='live-windows' className='mx-auto max-w-6xl px-4 py-16 sm:px-6'>
            <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
              <div>
                <p className='text-muted-foreground font-mono text-xs font-medium tracking-wider uppercase'>
                  Verified Public Records
                </p>
                <h2 className='text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl'>
                  Dated records. One verified reason to buy.
                </h2>
                <p className='text-muted-foreground mt-2 max-w-xl text-sm'>
                  Zero fictional demos. Every card below is pulled live from the MedTech &amp;
                  BioPharma Signal Graph with direct links to openFDA and ClinicalTrials.gov
                  filings.
                </p>
              </div>

              <Link
                href='/dashboard/prospects?vertical=healthcare'
                className='text-foreground inline-flex shrink-0 items-center font-mono text-xs font-medium hover:underline'
              >
                Explore all {totalOpenWindows.toLocaleString()} open windows →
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
                No active buying windows indexed yet in the Live Signal Graph. Open your workspace
                to refresh signal monitors.
              </div>
            )}
          </section>

          {/* Life-Sciences Signal Pillars */}
          <section id='verticals' className='border-border bg-card border-t py-16'>
            <div className='mx-auto max-w-6xl px-4 sm:px-6'>
              <p className='text-muted-foreground font-mono text-xs font-medium tracking-wider uppercase'>
                Healthcare &amp; Life Sciences Signal Graph
              </p>
              <h2 className='text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl'>
                Built exclusively for MedTech, BioPharma, CRO &amp; eClinical sellers.
              </h2>

              <div className='mt-8 grid gap-5 md:grid-cols-3'>
                {HEALTHCARE_PILLARS.map((pillar) => (
                  <div
                    key={pillar.title}
                    className='border-border bg-background flex flex-col justify-between rounded-xl border p-5'
                  >
                    <div>
                      <div className='flex items-center justify-between gap-2'>
                        <h3 className='text-foreground text-base font-semibold tracking-tight'>
                          {pillar.title}
                        </h3>
                        <span className='border-border bg-card text-secondary-foreground shrink-0 rounded border px-2 py-0.5 font-mono text-[10px]'>
                          {pillar.badge}
                        </span>
                      </div>

                      <p className='text-muted-foreground mt-3 text-xs leading-relaxed'>
                        <span className='text-foreground font-medium'>Records tracked: </span>
                        {pillar.records}.
                      </p>
                      <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
                        <span className='text-foreground font-medium'>Target buyers: </span>
                        {pillar.buyers}.
                      </p>
                    </div>

                    <div className='border-border/80 text-muted-foreground mt-5 flex items-center justify-between border-t pt-3 font-mono text-[11px]'>
                      <span>
                        {hcStats.companies.toLocaleString()} accounts ·{' '}
                        {hcStats.openWindows.toLocaleString()} open
                      </span>
                      <Link
                        href='/dashboard/prospects?vertical=healthcare'
                        className='text-foreground font-medium hover:underline'
                      >
                        Browse →
                      </Link>
                    </div>
                  </div>
                ))}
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
                    <li>• Full reasoning traces + mandatory primary-source URLs</li>
                    <li>• API &amp; agent integrations for enterprise revenue workflows</li>
                  </ul>
                </div>
              </div>
            </div>
          </section>

          {/* Design Partner Waitlist */}
          <section className='mx-auto max-w-6xl px-4 pb-20 sm:px-6'>
            <WaitlistCard sourcePage='/' />
          </section>
        </main>

        {/* Glassy Editorial Legal & Trust Footer */}
        <SiteFooter />
      </div>
    </SmoothScroll>
  );
}
