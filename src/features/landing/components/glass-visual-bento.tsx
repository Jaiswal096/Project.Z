import Link from 'next/link';
import { BlurFade } from '@/components/ui/blur-fade';

const SIGNAL_FEED_ITEMS = [
  { label: 'FDA Warning Letter · 21 CFR 820.30', score: '97%', tone: 'bg-signal-warn' },
  { label: 'Phase 3 Trial · Recruiting', score: '94%', tone: 'bg-signal-active' },
  { label: '510(k) Clearance', score: '91%', tone: 'bg-signal-info' }
] as const;

const GRAPH_SOURCES = ['ClinicalTrials', 'openFDA', 'Warning Letters'] as const;

export function GlassVisualBento() {
  return (
    <section
      id='capabilities'
      aria-label='Vigil core workflow visuals'
      className='mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16'
    >
      <div className='grid gap-5 md:grid-cols-3'>
        {/* Card 1 — Live Public Signals */}
        <BlurFade delay={0.04} duration={0.38} offset={10} inView>
          <article className='glass-card flex h-full flex-col justify-between rounded-2xl p-5'>
            <div>
              <h2 className='text-foreground text-base font-semibold tracking-tight'>
                Live Public Signals
              </h2>
              <p className='text-muted-foreground mt-1 text-xs'>
                FDA, clinical, and safety filings scored in real time.
              </p>
            </div>

            <div className='border-border/70 bg-background/55 mt-5 space-y-2 rounded-xl border p-3 backdrop-blur-md'>
              {SIGNAL_FEED_ITEMS.map((item) => (
                <div
                  key={item.label}
                  className='glass-panel flex items-center justify-between gap-2 rounded-lg px-2.5 py-2'
                >
                  <div className='flex min-w-0 items-center gap-2'>
                    <span className={`size-1.5 shrink-0 rounded-full ${item.tone}`} />
                    <span className='text-foreground truncate font-mono text-[11px]'>
                      {item.label}
                    </span>
                  </div>
                  <span className='border-signal-active/30 bg-signal-active-soft text-signal-active shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums'>
                    {item.score}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </BlurFade>

        {/* Card 2 — Unified Entity Graph */}
        <BlurFade delay={0.1} duration={0.38} offset={10} inView>
          <article className='glass-card flex h-full flex-col justify-between rounded-2xl p-5'>
            <div>
              <h2 className='text-foreground text-base font-semibold tracking-tight'>
                Unified Entity Graph
              </h2>
              <p className='text-muted-foreground mt-1 text-xs'>
                Fragmented registry IDs linked to one verified buyer account.
              </p>
            </div>

            <div className='border-border/70 bg-background/55 relative mt-5 flex items-center justify-between gap-2 rounded-xl border p-3.5 backdrop-blur-md'>
              <div className='relative z-10 flex flex-col gap-2'>
                {GRAPH_SOURCES.map((source) => (
                  <span
                    key={source}
                    className='glass-panel text-foreground rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-medium whitespace-nowrap'
                  >
                    {source}
                  </span>
                ))}
              </div>

              <svg
                aria-hidden='true'
                viewBox='0 0 112 96'
                className='h-24 w-20 shrink-0 sm:w-24'
                fill='none'
              >
                <defs>
                  <linearGradient
                    id='vigil-flow-line'
                    x1='0'
                    y1='0'
                    x2='112'
                    y2='0'
                    gradientUnits='userSpaceOnUse'
                  >
                    <stop offset='0%' stopColor='var(--muted-foreground)' stopOpacity='0.45' />
                    <stop offset='100%' stopColor='var(--signal-active)' stopOpacity='0.95' />
                  </linearGradient>
                </defs>
                <path
                  d='M4 16 C 48 16, 62 48, 108 48'
                  stroke='url(#vigil-flow-line)'
                  strokeWidth='1.75'
                />
                <path d='M4 48 L 108 48' stroke='url(#vigil-flow-line)' strokeWidth='1.75' />
                <path
                  d='M4 80 C 48 80, 62 48, 108 48'
                  stroke='url(#vigil-flow-line)'
                  strokeWidth='1.75'
                />
                <circle cx='4' cy='16' r='2.5' fill='var(--signal-active)' />
                <circle cx='4' cy='48' r='2.5' fill='var(--signal-active)' />
                <circle cx='4' cy='80' r='2.5' fill='var(--signal-active)' />
                <circle cx='106' cy='48' r='4' fill='var(--signal-active)' opacity='0.25' />
                <circle cx='106' cy='48' r='2.5' fill='var(--signal-active)' />
              </svg>

              <div className='glass-panel border-signal-active/40 relative z-10 flex flex-col items-start rounded-xl px-3 py-2.5'>
                <span className='bg-signal-active size-1.5 rounded-full' />
                <span className='text-foreground mt-1.5 font-mono text-[11px] font-semibold leading-tight'>
                  Verified
                  <br />
                  Account
                </span>
              </div>
            </div>
          </article>
        </BlurFade>

        {/* Card 3 — Instant Slack Delivery */}
        <BlurFade delay={0.16} duration={0.38} offset={10} inView>
          <article className='glass-card flex h-full flex-col justify-between rounded-2xl p-5'>
            <div>
              <h2 className='text-foreground text-base font-semibold tracking-tight'>
                Instant Slack Delivery
              </h2>
              <p className='text-muted-foreground mt-1 text-xs'>
                High-confidence windows pushed straight to your rep Slack channels.
              </p>
            </div>

            <div className='border-border/70 bg-background/55 mt-5 rounded-xl border p-3.5 backdrop-blur-md'>
              <div className='glass-panel rounded-xl p-3'>
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <span className='bg-primary text-primary-foreground flex h-5 w-5 items-center justify-center rounded font-mono text-[10px] font-semibold'>
                      V
                    </span>
                    <span className='text-foreground font-mono text-[11px] font-semibold'>
                      Vigil
                    </span>
                    <span className='bg-secondary text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[9px] uppercase'>
                      APP
                    </span>
                  </div>
                  <span className='text-muted-foreground font-mono text-[10px]'>Now</span>
                </div>

                <p className='border-l-signal-active text-foreground mt-2.5 border-l-2 pl-2.5 font-mono text-[11px] leading-snug'>
                  Vigil Alert · Pfizer · Phase 3 Recruiting
                </p>

                <div className='mt-3 flex items-center justify-between gap-2'>
                  <span className='text-muted-foreground font-mono text-[10px] tabular-nums'>
                    94% conf
                  </span>
                  <Link
                    href='/dashboard/prospects'
                    className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center rounded-full px-3 py-1 font-mono text-[10px] font-medium transition-colors'
                  >
                    Open Dossier
                  </Link>
                </div>
              </div>
            </div>
          </article>
        </BlurFade>
      </div>
    </section>
  );
}
