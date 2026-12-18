'use client';

import type { WarningLetterMetadata } from '@/lib/db/types';

interface WarningLetterPillProps {
  urgency?: string | null;
}

export function WarningLetterRemediationPill({ urgency }: WarningLetterPillProps) {
  return (
    <span className='remediation-pill inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide uppercase'>
      <span className='bg-destructive h-1.5 w-1.5 rounded-full' />
      FDA Warning Letter · Remediation
      {urgency === 'critical' ? ' (Critical)' : ''}
    </span>
  );
}

interface WarningLetterDetailsProps {
  meta?: WarningLetterMetadata | null;
  sourceUrl: string;
  compact?: boolean;
}

export function WarningLetterDetails({
  meta,
  sourceUrl,
  compact = false
}: WarningLetterDetailsProps) {
  if (!meta) return null;

  const cfrs = meta.cfrCitations.slice(0, compact ? 3 : 8);
  const categories = meta.deficiencyCategories.slice(0, compact ? 3 : 6);
  const extraCfrs = meta.cfrCitations.length - cfrs.length;

  if (cfrs.length === 0 && categories.length === 0) {
    return null;
  }

  return (
    <div
      className={
        compact
          ? 'mt-1.5 flex flex-wrap items-center gap-1'
          : 'mt-2.5 flex flex-wrap items-center gap-1.5'
      }
    >
      {cfrs.map((cfr) => (
        <a
          key={cfr}
          href={sourceUrl}
          target='_blank'
          rel='noreferrer'
          title={`View ${cfr} citation in official FDA Warning Letter`}
          className='cfr-chip inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-opacity hover:opacity-80'
        >
          <span>{cfr}</span>
          <span aria-hidden='true'>↗</span>
        </a>
      ))}
      {extraCfrs > 0 && (
        <span className='text-muted-foreground font-mono text-[10px]'>+{extraCfrs} more</span>
      )}
      {categories.map((cat) => (
        <span
          key={cat}
          className='border-border bg-secondary/80 text-secondary-foreground inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium'
        >
          {cat}
        </span>
      ))}
      {!compact && meta.issuingOffice && (
        <span className='text-muted-foreground font-mono text-[10px]'>
          {meta.issuingOffice}
          {meta.postedDate ? ` · Posted ${meta.postedDate}` : ''}
        </span>
      )}
    </div>
  );
}
