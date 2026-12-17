'use client';

import { useId, useState } from 'react';
import { toast } from 'sonner';
import {
  formatShortMonospaceDate,
  formatSignalLabel,
  VERTICAL_LABELS
} from '@/features/audit/types';
import type { ExecutiveBriefPayload } from '@/app/api/prospects/[id]/brief/route';

interface ExecutiveBriefPanelProps {
  companyId: string;
  companyName: string;
  open: boolean;
  onClose: () => void;
}

function handlePrintPdf() {
  window.print();
}

export function ExecutiveBriefPanel({
  companyId,
  companyName,
  open,
  onClose
}: ExecutiveBriefPanelProps) {
  const [sellerName, setSellerName] = useState('Acme Revenue Systems');
  const [sellerOffering, setSellerOffering] = useState(
    'automated compliance, deployment, and operational analytics platform'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState<ExecutiveBriefPayload | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  const sellerNameId = useId();
  const sellerOfferingId = useId();

  if (!open) return null;

  async function generateBrief() {
    setLoading(true);
    setError(null);
    setCopiedMd(false);

    try {
      const resp = await fetch(`/api/prospects/${encodeURIComponent(companyId)}/brief`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sellerName: sellerName.trim(),
          sellerOffering: sellerOffering.trim()
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data?.brief) {
        const message = data?.error ?? 'Failed to compile executive brief.';
        setError(message);
        toast.error(message);
        return;
      }
      setBrief(data.brief as ExecutiveBriefPayload);
      toast.success(`Pre-call brief compiled for ${companyName}`);
    } catch {
      const message = 'Network error while compiling pre-call brief.';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyMarkdown() {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(brief.markdown);
      setCopiedMd(true);
      toast.success('Executive brief Markdown copied');
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      toast.error('Clipboard access blocked in this browser');
    }
  }

  function handleDownloadMarkdown() {
    if (!brief) return;
    const blob = new Blob([brief.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    a.href = url;
    a.download = `${slug || 'account'}-pre-call-brief.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('Downloaded pre-call Markdown brief');
  }

  return (
    <div
      data-surface='editorial-light'
      className='fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-foreground/50 p-4 backdrop-blur-xs sm:p-8 print:static print:inset-auto print:block print:bg-card print:p-0'
    >
      <div className='w-full max-w-4xl rounded-2xl border border-border bg-card shadow-xl print:max-w-none print:rounded-none print:border-none print:shadow-none'>
        {/* Controls Header (Hidden in Printed PDF) */}
        <div className='border-b border-border bg-background p-5 print:hidden'>
          <div className='flex items-start justify-between gap-4'>
            <div>
              <p className='font-mono text-[10px] uppercase tracking-wider text-muted-foreground'>
                1-Click Pre-Call Deal Room
              </p>
              <h2 className='mt-0.5 text-lg font-semibold tracking-tight text-foreground'>
                Executive Business Case &amp; ROI Brief — {companyName}
              </h2>
            </div>

            <button
              type='button'
              onClick={onClose}
              className='cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground hover:border-primary hover:text-foreground'
            >
              Close ✕
            </button>
          </div>

          <div className='mt-4 grid gap-3 sm:grid-cols-12'>
            <div className='sm:col-span-4'>
              <label
                htmlFor={sellerNameId}
                className='block font-mono text-[10px] uppercase text-muted-foreground'
              >
                Your Company Name
              </label>
              <input
                id={sellerNameId}
                type='text'
                value={sellerName}
                onChange={(e) => setSellerName(e.target.value)}
                className='mt-1 h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground focus:border-primary focus:outline-none'
              />
            </div>

            <div className='sm:col-span-5'>
              <label
                htmlFor={sellerOfferingId}
                className='block font-mono text-[10px] uppercase text-muted-foreground'
              >
                What You Sell (Tailors ROI &amp; Hooks)
              </label>
              <input
                id={sellerOfferingId}
                type='text'
                value={sellerOffering}
                onChange={(e) => setSellerOffering(e.target.value)}
                className='mt-1 h-9 w-full rounded-lg border border-input bg-card px-2.5 text-xs text-foreground focus:border-primary focus:outline-none'
              />
            </div>

            <div className='flex items-end sm:col-span-3'>
              <button
                type='button'
                disabled={loading}
                onClick={() => void generateBrief()}
                className='h-9 w-full cursor-pointer rounded-lg bg-primary px-3 font-mono text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
              >
                {loading ? 'Compiling...' : brief ? 'Regenerate Brief' : 'Compile Brief →'}
              </button>
            </div>
          </div>

          {brief && (
            <div className='mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3'>
              <span className='font-mono text-[11px] text-muted-foreground'>
                Compiled via{' '}
                <strong className='text-foreground'>
                  {brief.generationMode === 'signalledger-ai'
                    ? 'SignalLedger AI'
                    : 'Structured Signal Model'}
                </strong>{' '}
                in {brief.latencyMs}ms · {brief.citedTriggers.length} verified sources locked
              </span>

              <div className='flex flex-wrap items-center gap-2 font-mono text-xs'>
                <button
                  type='button'
                  onClick={() => void handleCopyMarkdown()}
                  className='cursor-pointer rounded-lg border border-border bg-card px-3 py-1.5 text-foreground hover:border-primary'
                >
                  {copiedMd ? 'Copied .md' : 'Copy Markdown'}
                </button>
                <button
                  type='button'
                  onClick={handleDownloadMarkdown}
                  className='cursor-pointer rounded-lg border border-border bg-card px-3 py-1.5 text-foreground hover:border-primary'
                >
                  Download .md
                </button>
                <button
                  type='button'
                  onClick={handlePrintPdf}
                  className='cursor-pointer rounded-lg bg-primary px-3 py-1.5 text-primary-foreground hover:bg-primary/90'
                >
                  Print / Save PDF
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className='mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'>
              {error}
            </div>
          )}
        </div>

        {/* Printable 1-Page Executive Document Body */}
        <div className='p-6 sm:p-8 print:p-4'>
          {!brief && !loading && (
            <div className='rounded-xl border border-dashed border-input bg-background p-10 text-center'>
              <p className='font-mono text-xs uppercase tracking-wider text-muted-foreground/75'>
                Zero-Hallucination Executive Dossier
              </p>
              <p className='mx-auto mt-2 max-w-md text-sm text-muted-foreground'>
                Customize your company offering above and click <strong>Compile Brief</strong> to
                generate a source-cited 1-page business case with buying-committee hooks, discovery
                questions, and ROI value drivers.
              </p>
            </div>
          )}

          {loading && (
            <div className='space-y-3 py-8'>
              <div className='h-5 w-2/3 animate-pulse rounded bg-muted' />
              <div className='h-20 w-full animate-pulse rounded bg-secondary' />
              <div className='h-32 w-full animate-pulse rounded bg-secondary' />
            </div>
          )}

          {brief && !loading && (
            <article className='space-y-6 text-foreground'>
              {/* Document Masthead */}
              <div className='flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4'>
                <div>
                  <p className='font-mono text-[10px] uppercase tracking-wider text-muted-foreground'>
                    SignalLedger Executive Account Brief · {brief.briefId}
                  </p>
                  <h1 className='mt-1 text-xl font-semibold tracking-tight text-foreground'>
                    {brief.account.canonicalName}
                  </h1>
                  <p className='mt-0.5 font-mono text-xs text-muted-foreground'>
                    {VERTICAL_LABELS[brief.account.vertical]}
                    {brief.account.location ? ` · ${brief.account.location}` : ''}
                    {brief.account.domain ? ` · ${brief.account.domain}` : ''}
                  </p>
                </div>

                <div className='rounded-lg border border-border bg-background px-3.5 py-2 text-right font-mono text-xs'>
                  <p className='font-semibold text-foreground'>
                    {brief.account.confidencePct}% Confidence ·{' '}
                    {brief.account.windowStatus.toUpperCase()}
                  </p>
                  {brief.account.windowCloseDate && (
                    <p className='text-[11px] text-muted-foreground'>
                      Window closes {formatShortMonospaceDate(brief.account.windowCloseDate)}
                    </p>
                  )}
                </div>
              </div>

              {/* Headline & Executive Summary */}
              <section>
                <h2 className='text-base font-semibold text-foreground'>{brief.headline}</h2>
                <p className='mt-2 text-sm leading-relaxed text-secondary-foreground'>
                  {brief.executiveSummary}
                </p>
                <div className='mt-3 rounded-lg border border-border bg-background p-3 text-xs leading-relaxed text-foreground'>
                  <strong className='font-mono uppercase text-muted-foreground'>
                    Timing Window:{' '}
                  </strong>
                  {brief.whyNowUrgency}
                </div>
              </section>

              {/* Cited Operational Evidence */}
              <section>
                <h3 className='font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                  Verified Public-Record Triggers ({brief.citedTriggers.length})
                </h3>
                <ul className='mt-2.5 space-y-2'>
                  {brief.citedTriggers.map((t) => (
                    <li
                      key={t.id}
                      className='flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs'
                    >
                      <div className='min-w-0 flex-1'>
                        <span className='font-mono font-semibold text-foreground'>
                          {formatShortMonospaceDate(t.eventDate)}
                        </span>{' '}
                        <span className='font-mono text-[10px] uppercase text-muted-foreground'>
                          [{formatSignalLabel(t.signalType)}]
                        </span>{' '}
                        <span className='text-foreground'>{t.title}</span>
                      </div>
                      <a
                        href={t.sourceUrl}
                        target='_blank'
                        rel='noreferrer'
                        className='shrink-0 font-mono text-[10px] text-muted-foreground underline'
                      >
                        Source ↗
                      </a>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Stakeholder Angles & Discovery Questions */}
              <div className='grid gap-5 md:grid-cols-2'>
                <section>
                  <h3 className='font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                    Buying-Committee Positioning
                  </h3>
                  <div className='mt-2.5 space-y-2.5'>
                    {brief.stakeholderAngles.map((s) => (
                      <div
                        key={s.role}
                        className='rounded-lg border border-border bg-background p-3 text-xs'
                      >
                        <p className='font-semibold text-foreground'>{s.role}</p>
                        <p className='mt-1 text-muted-foreground'>
                          <strong>Priority:</strong> {s.priority}
                        </p>
                        <p className='mt-1 text-foreground'>
                          <strong>Hook:</strong> {s.openingHook}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>

                <section>
                  <h3 className='font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                    High-Signal Discovery Questions
                  </h3>
                  <ol className='mt-2.5 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-foreground'>
                    {brief.discoveryQuestions.map((q, idx) => (
                      <li key={`${idx}-${q.slice(0, 24)}`}>{q}</li>
                    ))}
                  </ol>
                </section>
              </div>

              {/* ROI Business Case Table */}
              <section>
                <h3 className='font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                  Value &amp; ROI Framework ({brief.sellerContext.sellerName})
                </h3>
                <div className='mt-2.5 overflow-hidden rounded-lg border border-border'>
                  <table className='w-full border-collapse text-left text-xs'>
                    <thead>
                      <tr className='border-b border-border bg-background font-mono text-[10px] uppercase text-muted-foreground'>
                        <th className='px-3 py-2 font-medium'>Value Lever</th>
                        <th className='px-3 py-2 font-medium'>Operational Driver</th>
                        <th className='px-3 py-2 font-medium'>Verified Evidence Basis</th>
                      </tr>
                    </thead>
                    <tbody className='divide-y divide-border/70'>
                      {brief.roiLevers.map((lever) => (
                        <tr key={lever.metric}>
                          <td className='px-3 py-2.5 font-semibold text-foreground'>
                            {lever.metric}
                          </td>
                          <td className='px-3 py-2.5 text-secondary-foreground'>{lever.driver}</td>
                          <td className='px-3 py-2.5 font-mono text-[11px] text-muted-foreground'>
                            {lever.proofBasis}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Recommended Next Step */}
              <section className='rounded-xl border border-primary bg-primary p-4 text-xs text-primary-foreground print:border-input print:bg-background print:text-foreground'>
                <p className='font-mono text-[10px] uppercase tracking-wider text-primary-foreground/75 print:text-muted-foreground'>
                  Recommended Execution Next Step
                </p>
                <p className='mt-1 leading-relaxed'>{brief.recommendedNextStep}</p>
              </section>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
