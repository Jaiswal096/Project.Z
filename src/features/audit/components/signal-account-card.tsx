'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import type { AuditMatchItem } from '../types';
import { formatShortMonospaceDate, formatSignalLabel, VERTICAL_LABELS } from '../types';
import {
  WarningLetterDetails,
  WarningLetterRemediationPill
} from '@/components/warning-letter-badges';

interface SignalAccountCardProps {
  item: AuditMatchItem;
  rank?: number;
}

const VERTICAL_PILL_CLASSES: Record<AuditMatchItem['company']['vertical'], string> = {
  healthcare: 'vertical-pill-healthcare',
  tech_infra: 'vertical-pill-tech_infra',
  public_infra: 'vertical-pill-public_infra'
};

function getStatusStyles(status: AuditMatchItem['activeWindow']['status']) {
  if (status === 'open') {
    return {
      dot: 'bg-signal-active',
      badge: 'border-signal-active/30 bg-signal-active-soft text-signal-active',
      label: 'Window open'
    };
  }
  if (status === 'closing') {
    return {
      dot: 'bg-signal-warn',
      badge: 'border-signal-warn/30 bg-signal-warn-soft text-signal-warn',
      label: 'Closing soon'
    };
  }
  return {
    dot: 'bg-muted-foreground',
    badge: 'border-border bg-muted text-muted-foreground',
    label: 'Window closed'
  };
}

function computeDaysLeft(closeDateIso: string): number {
  const closeMs = Date.parse(`${closeDateIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(closeMs)) return 0;
  return Math.max(0, Math.ceil((closeMs - Date.now()) / 86_400_000));
}

export function SignalAccountCard({ item, rank }: SignalAccountCardProps) {
  const { company, activeWindow, recentSignals, signalCount, personalizedOpener } = item;
  const [copiedOpener, setCopiedOpener] = useState(false);

  const statusUi = getStatusStyles(activeWindow.status);
  const confidencePct = Math.round(activeWindow.confidenceScore * 100);
  const daysLeft = computeDaysLeft(activeWindow.windowCloseDate);
  const location = [company.hqCity, company.hqState].filter(Boolean).join(', ');

  async function handleCopyOpener() {
    if (!personalizedOpener) return;
    try {
      await navigator.clipboard.writeText(personalizedOpener);
      setCopiedOpener(true);
      toast.success(`Cold opener copied for ${company.canonicalName}`);
      setTimeout(() => setCopiedOpener(false), 1800);
    } catch {
      toast.error('Clipboard access denied');
    }
  }

  return (
    <article className='glass-card group flex w-full flex-col justify-between rounded-xl p-5'>
      <div>
        {/* Card Header: Entity + Window Status */}
        <div className='flex items-start justify-between gap-3'>
          <div className='min-w-0'>
            <div className='flex flex-wrap items-center gap-2'>
              {typeof rank === 'number' && (
                <span className='text-muted-foreground/75 font-mono text-[11px] font-medium tabular-nums'>
                  0{rank}
                </span>
              )}
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-wider uppercase ${VERTICAL_PILL_CLASSES[company.vertical]}`}
              >
                {VERTICAL_LABELS[company.vertical]}
              </span>
            </div>

            <h3 className='text-foreground mt-2 truncate text-base font-semibold tracking-tight'>
              <Link
                href={`/dashboard/prospects/${encodeURIComponent(company.id)}`}
                prefetch={true}
                className='hover:underline'
              >
                {company.canonicalName}
              </Link>
            </h3>

            <p className='text-muted-foreground mt-0.5 truncate font-mono text-xs'>
              {company.domain ?? (location || 'Verified public-record entity')}
              {company.domain && location ? ` · ${location}` : ''}
            </p>
          </div>

          <div className='flex shrink-0 flex-col items-end gap-1.5'>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${statusUi.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusUi.dot}`} />
              {statusUi.label}
            </span>
            <span className='text-muted-foreground font-mono text-[11px] tabular-nums'>
              {confidencePct}% conf · {daysLeft}d left
            </span>
          </div>
        </div>

        {/* Synthesized Why Now */}
        <div className='border-border/75 bg-background/75 mt-4 rounded-lg border p-3 backdrop-blur-xs'>
          <p className='text-muted-foreground font-mono text-[10px] font-medium tracking-wider uppercase'>
            Why now
          </p>
          <p className='text-foreground/90 mt-1 text-sm leading-relaxed'>{activeWindow.whyNow}</p>
        </div>

        {/* Chronological Evidence Chain */}
        <div className='mt-4'>
          <div className='mb-2 flex items-center justify-between'>
            <span className='text-muted-foreground font-mono text-[10px] font-medium tracking-wider uppercase tabular-nums'>
              Verified Records ({signalCount})
            </span>
            <span className='text-muted-foreground/75 font-mono text-[10px]'>Source-linked</span>
          </div>

          <ol className='border-border relative flex flex-col gap-2.5 border-l pl-3.5'>
            {recentSignals.map((sig) => {
              const isWarningLetter = sig.signalType === 'fda_warning_letter';
              return (
                <li key={sig.id} className='relative'>
                  <span
                    className={`absolute top-1.5 -left-[18px] size-2 rounded-full border ${
                      isWarningLetter
                        ? 'border-destructive bg-destructive'
                        : 'border-border bg-card'
                    }`}
                  />
                  <div className='flex flex-wrap items-center gap-1.5'>
                    <span className='border-border/90 bg-background/90 text-foreground rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide tabular-nums'>
                      {formatShortMonospaceDate(sig.eventDate)}
                    </span>
                    {isWarningLetter ? (
                      <WarningLetterRemediationPill
                        urgency={sig.warningMetadata?.remediationUrgency}
                      />
                    ) : (
                      <span className='text-muted-foreground font-mono text-[10px] tracking-wide uppercase'>
                        {formatSignalLabel(sig.signalType)}
                      </span>
                    )}
                  </div>
                  <a
                    href={sig.sourceUrl}
                    target='_blank'
                    rel='noreferrer'
                    className='text-foreground/90 hover:text-foreground mt-1 line-clamp-2 block text-xs leading-snug transition-colors hover:underline'
                    title='Verify original public record'
                  >
                    {sig.title} <span className='text-muted-foreground/75'>↗</span>
                  </a>
                  {isWarningLetter && (
                    <WarningLetterDetails
                      meta={sig.warningMetadata}
                      sourceUrl={sig.sourceUrl}
                      compact
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        {personalizedOpener && (
          <div className='border-border/70 bg-card/80 mt-4 rounded-lg border p-3'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Ready-to-Send Cold Opener
              </span>
              <button
                type='button'
                onClick={() => void handleCopyOpener()}
                className='border-border bg-background text-foreground hover:border-primary cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors'
              >
                {copiedOpener ? 'Copied ✓' : 'Copy Cold Opener'}
              </button>
            </div>
            <p className='text-secondary-foreground mt-1.5 line-clamp-3 text-xs leading-relaxed'>
              {personalizedOpener}
            </p>
          </div>
        )}
      </div>

      {/* Card Footer: Decision Makers & Dossier Link */}
      <div className='border-border/70 mt-5 flex items-center justify-between gap-2 border-t pt-3.5'>
        <div className='flex min-w-0 flex-wrap gap-1'>
          {activeWindow.decisionMakerRoles.slice(0, 2).map((role) => (
            <span
              key={role}
              className='bg-secondary text-secondary-foreground max-w-[165px] truncate rounded px-2 py-0.5 text-[11px] font-medium'
            >
              {role}
            </span>
          ))}
        </div>

        <Link
          href={`/dashboard/prospects/${encodeURIComponent(company.id)}`}
          prefetch={true}
          className='text-foreground hover:text-muted-foreground shrink-0 font-mono text-xs font-medium transition-colors'
        >
          Dossier →
        </Link>
      </div>
    </article>
  );
}
