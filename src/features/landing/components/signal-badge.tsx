import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';
import type { ContactWindow, SignalCategory } from '@/features/prospects/api/types';

interface SignalDateBadgeProps {
  dateLabel: string;
  category: SignalCategory;
  className?: string;
}

const CATEGORY_META: Record<
  SignalCategory,
  {
    label: string;
    toneClass: string;
    icon: keyof typeof Icons;
  }
> = {
  loan: {
    label: 'SBA / UCC',
    toneClass: 'border-signal-warn/25 bg-signal-warn-soft text-signal-warn',
    icon: 'bank'
  },
  permit: {
    label: 'PERMIT',
    toneClass: 'border-signal-active/25 bg-signal-active-soft text-signal-active',
    icon: 'bolt'
  },
  customs: {
    label: 'CUSTOMS',
    toneClass: 'border-signal-info/25 bg-signal-info-soft text-signal-info',
    icon: 'truck'
  },
  hiring: {
    label: 'HIRING',
    toneClass: 'border-border bg-secondary text-secondary-foreground',
    icon: 'teams'
  },
  filing: {
    label: 'FILING',
    toneClass: 'border-border bg-secondary text-secondary-foreground',
    icon: 'post'
  }
};

export function getSignalCategoryMeta(category: SignalCategory) {
  return CATEGORY_META[category];
}

export function SignalDateBadge({ dateLabel, category, className }: SignalDateBadgeProps) {
  const meta = CATEGORY_META[category];
  const Icon = Icons[meta.icon];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wider uppercase',
        meta.toneClass,
        className
      )}
    >
      <Icon className='size-3 shrink-0' />
      <span>{dateLabel}</span>
      <span className='opacity-50'>·</span>
      <span>{meta.label}</span>
    </span>
  );
}

interface ContactWindowGaugeProps {
  contactWindow: ContactWindow;
  compact?: boolean;
}

export function ContactWindowGauge({ contactWindow, compact = false }: ContactWindowGaugeProps) {
  const markerLeft = `${Math.min(88, Math.max(12, contactWindow.progressPercent))}%`;

  return (
    <div className={cn('space-y-3', compact && 'space-y-2.5')}>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-2'>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider',
              contactWindow.status === 'reach_out_now'
                ? 'border-signal-active/30 bg-signal-active-soft text-signal-active'
                : 'border-signal-info/30 bg-signal-info-soft text-signal-info'
            )}
          >
            <span
              className={cn(
                'size-1.5 rounded-full',
                contactWindow.status === 'reach_out_now' ? 'bg-signal-active' : 'bg-signal-info'
              )}
            />
            {contactWindow.statusLabel}
          </span>
          <span className='text-muted-foreground font-mono text-xs tabular-nums'>
            {contactWindow.daysLeft} days left
          </span>
        </div>
        <span className='text-muted-foreground font-mono text-[11px] uppercase tracking-wider'>
          Active buying window
        </span>
      </div>

      <div className='relative pt-5 pb-1'>
        <div
          className='text-foreground absolute top-0 -translate-x-1/2 font-mono text-[10px] font-medium uppercase tracking-wider'
          style={{ left: markerLeft }}
        >
          Today
        </div>
        <div className='bg-border relative h-1 w-full rounded-full'>
          <div
            className='bg-primary absolute top-0 left-0 h-1 rounded-full'
            style={{ width: markerLeft }}
          />
          <span className='bg-primary border-card absolute top-1/2 left-0 size-2.5 -translate-y-1/2 rounded-full border-2' />
          <span
            className='bg-primary border-card ring-border absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ring-2'
            style={{ left: markerLeft }}
          />
          <span className='bg-card border-border absolute top-1/2 right-0 size-2.5 -translate-y-1/2 rounded-full border' />
        </div>
      </div>

      <div className='grid grid-cols-3 gap-3 text-left'>
        <div>
          <p className='text-foreground text-xs font-medium'>Money moved</p>
          <p className='text-muted-foreground font-mono text-[11px] uppercase'>
            {contactWindow.moneyMovedDate}
          </p>
        </div>
        <div>
          <p className='text-foreground text-xs font-medium'>Best 90 days</p>
          <p className='text-muted-foreground font-mono text-[11px] uppercase'>
            Through {contactWindow.bestWindowEndDate}
          </p>
        </div>
        <div className='text-right'>
          <p className='text-foreground text-xs font-medium'>Window closes</p>
          <p className='text-muted-foreground font-mono text-[11px] uppercase'>
            {contactWindow.windowClosesDate}
          </p>
        </div>
      </div>
    </div>
  );
}
