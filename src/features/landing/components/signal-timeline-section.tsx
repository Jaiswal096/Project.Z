import Link from 'next/link';
import { Icons } from '@/components/icons';
import { SignalDateBadge } from './signal-badge';

const TIMELINE_RECORDS = [
  {
    id: 'tl-loan',
    dateLabel: 'JAN 12',
    category: 'loan' as const,
    title: 'Loan',
    detail: 'SBA 7(a) annex expansion financing',
    offsetClass: 'sm:translate-y-4 sm:translate-x-4'
  },
  {
    id: 'tl-permit',
    dateLabel: 'MAY 08',
    category: 'permit' as const,
    title: 'Permit',
    detail: '2,000-amp industrial electrical sign-off',
    offsetClass: 'sm:-translate-y-6 sm:translate-x-10'
  },
  {
    id: 'tl-customs',
    dateLabel: 'SEP 20',
    category: 'customs' as const,
    title: 'Customs',
    detail: '18,400 kg press brake & laser arrival',
    offsetClass: 'sm:translate-y-8 sm:translate-x-2'
  }
];

export function SignalTimelineSection() {
  return (
    <section id='signals' className='scroll-mt-24 py-10 sm:py-14'>
      <div className='border-border bg-card grid overflow-hidden rounded-2xl border shadow-xs lg:grid-cols-12'>
        <div className='flex flex-col justify-center space-y-5 p-7 sm:p-10 lg:col-span-5'>
          <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
            01 · CHRONOLOGICAL CORRELATION
          </span>
          <h2 className='font-serif text-3xl leading-[1.12] font-normal tracking-tight sm:text-4xl'>
            Three records.
            <br />
            One reason to buy.
          </h2>
          <p className='text-muted-foreground text-sm leading-relaxed sm:text-base'>
            A loan, then a permit, then new machines arriving. Revenue Intel puts each company’s
            public records in date order and reads them together so your reps reach out at the exact
            moment budget turns into deployment.
          </p>
          <div>
            <Link
              href='/dashboard/prospects'
              className='text-signal-info inline-flex items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline'
            >
              <span>Explore buyer signal ledger</span>
              <Icons.arrowRight className='size-3.5' />
            </Link>
          </div>
        </div>

        <div className='border-border editorial-dot-grid bg-muted/35 relative flex min-h-[340px] items-center justify-center border-t p-6 sm:p-10 lg:col-span-7 lg:border-t-0 lg:border-l'>
          {/* Horizontal timeline rail matching Clean signal timeline */}
          <div
            aria-hidden
            className='bg-border absolute right-8 left-8 top-1/2 h-px -translate-y-1/2'
          />

          <div className='relative z-10 grid w-full max-w-2xl gap-4 sm:grid-cols-3 sm:gap-3'>
            {TIMELINE_RECORDS.map((item) => {
              const Icon =
                item.category === 'loan'
                  ? Icons.bank
                  : item.category === 'permit'
                    ? Icons.bolt
                    : Icons.truck;

              return (
                <div
                  key={item.id}
                  className={`border-border bg-card relative rounded-xl border p-3.5 shadow-xs transition-transform ${item.offsetClass}`}
                >
                  <div className='border-border bg-card absolute -top-2.5 -right-2.5 flex size-6 items-center justify-center rounded-full border shadow-2xs'>
                    <Icon className='text-foreground size-3.5' />
                  </div>
                  <SignalDateBadge dateLabel={item.dateLabel} category={item.category} />
                  <p className='text-foreground mt-2.5 text-sm font-semibold'>{item.title}</p>
                  <p className='text-muted-foreground mt-0.5 text-xs leading-snug'>{item.detail}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
