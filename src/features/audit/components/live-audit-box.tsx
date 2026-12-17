'use client';

import { type SubmitEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { toast } from 'sonner';
import { BorderBeam } from '@/components/ui/border-beam';
import type { AuditResponse } from '../types';
import { VERTICAL_LABELS } from '../types';
import { SignalAccountCard } from './signal-account-card';

const SCAN_STEPS = ['Reading positioning', 'Extracting ICP', 'Ranking live windows'] as const;

const PRESET_DOMAINS = [
  { label: 'medtronic.com', tag: 'Healthcare' },
  { label: 'datadoghq.com', tag: 'Tech Infra' },
  { label: 'palantir.com', tag: 'Public & Defense' }
];

export function LiveAuditBox() {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [copiedAngle, setCopiedAngle] = useState(false);
  const [scanStep, setScanStep] = useState(0);

  useEffect(() => {
    if (!loading) return;

    const timer = window.setInterval(() => {
      setScanStep((prev) => (prev < SCAN_STEPS.length - 1 ? prev + 1 : prev));
    }, 900);

    return () => window.clearInterval(timer);
  }, [loading]);

  async function runAudit(targetUrl: string) {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setError('Enter a company domain such as medtronic.com or datadoghq.com.');
      return;
    }

    setUrlInput(trimmed);
    setScanStep(0);
    setLoading(true);
    setError(null);
    setCopiedAngle(false);

    try {
      const resp = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, limit: 3 })
      });

      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error ?? 'Unable to audit that URL right now.');
        return;
      }

      setAudit(data as AuditResponse);
    } catch {
      setError('Network error while running live buying-window audit.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void runAudit(urlInput);
  }

  async function handleCopyAngle() {
    if (!audit?.icp.outreachAngle) return;
    try {
      await navigator.clipboard.writeText(audit.icp.outreachAngle);
      setCopiedAngle(true);
      toast.success('Outreach angle copied to clipboard', {
        description: `${audit.icp.sellerName} positioning angle ready to paste.`
      });
      setTimeout(() => setCopiedAngle(false), 2000);
    } catch {
      toast.error('Clipboard access denied');
    }
  }

  return (
    <div className='mx-auto mt-9 w-full max-w-4xl'>
      {/* Main Input Container */}
      <div className='glass-panel relative overflow-hidden rounded-2xl p-2'>
        <BorderBeam
          size={loading ? 130 : 90}
          duration={loading ? 2.4 : 8}
          borderWidth={1.5}
          colorFrom='oklch(0.47 0.14 155 / 0.85)'
          colorTo='oklch(0.58 0.13 70 / 0.6)'
        />
        <form
          onSubmit={handleSubmit}
          className='relative flex flex-col gap-2 sm:flex-row sm:items-center'
        >
          <div className='flex flex-1 items-center gap-2.5 px-3 py-1.5'>
            <span className='text-muted-foreground/75 font-mono text-xs select-none'>https://</span>
            <input
              type='text'
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder='yourcompany.com'
              aria-label='Company website URL'
              disabled={loading}
              className='text-foreground placeholder:text-muted-foreground/75 w-full bg-transparent text-sm focus:outline-none disabled:opacity-60'
            />
          </div>

          <button
            type='submit'
            disabled={loading}
            className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60'
          >
            {loading ? (
              <>
                <span className='border-primary-foreground/40 border-t-primary-foreground h-3.5 w-3.5 animate-spin rounded-full border-2' />
                Scanning live records...
              </>
            ) : (
              <>Find 3 live buying windows →</>
            )}
          </button>
        </form>
      </div>

      {/* Quick Presets + Zero-Gate Guarantee */}
      <div className='text-muted-foreground mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs'>
        <div className='flex flex-wrap items-center gap-1.5'>
          <span className='text-muted-foreground/75 font-mono text-[11px]'>Try live:</span>
          {PRESET_DOMAINS.map((preset) => (
            <button
              key={preset.label}
              type='button'
              disabled={loading}
              onClick={() => void runAudit(preset.label)}
              className='border-border bg-card text-secondary-foreground hover:border-foreground/40 hover:text-foreground cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors disabled:opacity-50'
            >
              {preset.label} <span className='text-muted-foreground/75'>({preset.tag})</span>
            </button>
          ))}
        </div>

        <span className='text-muted-foreground/75 font-mono text-[11px]'>
          No demo wall · Real public records · Cited sources
        </span>
      </div>

      {/* Validation / Runtime Error */}
      {error && (
        <div className='border-destructive/30 bg-destructive/10 text-destructive mt-4 rounded-xl border px-4 py-3 text-sm'>
          {error}
        </div>
      )}

      {/* Animated Scanning Status + Skeleton Strip */}
      <AnimatePresence mode='wait'>
        {loading && (
          <motion.div
            key='audit-scanning'
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className='glass-panel mt-6 rounded-2xl p-5'
          >
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div className='text-muted-foreground flex flex-wrap items-center gap-3 font-mono text-xs'>
                <span className='bg-signal-active inline-flex size-2 animate-pulse rounded-full' />
                <AnimatePresence mode='wait'>
                  <motion.span
                    key={scanStep}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -5 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className='text-foreground font-medium'
                  >
                    {SCAN_STEPS[scanStep]}
                  </motion.span>
                </AnimatePresence>
              </div>

              <div className='flex items-center gap-1.5 font-mono text-[10px]'>
                {SCAN_STEPS.map((label, idx) => (
                  <span
                    key={label}
                    className={`rounded-full px-2 py-0.5 transition-colors ${
                      idx <= scanStep
                        ? 'bg-signal-active-soft text-signal-active border-signal-active/30 border'
                        : 'bg-muted text-muted-foreground border-border border'
                    }`}
                  >
                    0{idx + 1}
                  </span>
                ))}
              </div>
            </div>

            <div className='mt-4 grid gap-4 md:grid-cols-3'>
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className='border-border bg-muted/70 h-56 animate-pulse rounded-xl border'
                />
              ))}
            </div>
          </motion.div>
        )}

        {/* Live Audit Results */}
        {!loading && audit && (
          <motion.div
            key={`audit-results-${audit.icp.sellerName}-${audit.matches.length}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className='mt-6 flex flex-col gap-4 text-left'
          >
            {/* Inferred Seller ICP Banner */}
            <div className='glass-panel rounded-2xl p-5'>
              <div className='flex flex-wrap items-start justify-between gap-4'>
                <div className='max-w-2xl'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <span className='border-signal-active/30 bg-signal-active-soft text-signal-active inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums'>
                      <span className='bg-signal-active size-1.5 rounded-full' />
                      {audit.meta.cached
                        ? `Cached · ${audit.meta.latencyMs}ms`
                        : `${(audit.meta.latencyMs / 1000).toFixed(1)}s`}
                    </span>
                    <span className='border-border bg-card/80 text-foreground rounded-full border px-2.5 py-0.5 font-mono text-[11px] tabular-nums'>
                      {audit.meta.extractionMode === 'signalledger-ai' ||
                      audit.meta.extractionMode === 'gemini-2.5-flash'
                        ? `SignalLedger AI · ${(audit.meta.latencyMs / 1000).toFixed(1)}s`
                        : `Verified Signal Engine · ${audit.meta.latencyMs}ms`}
                    </span>
                  </div>

                  <h2 className='text-foreground mt-2.5 text-lg font-semibold tracking-tight'>
                    {audit.icp.sellerName}{' '}
                    <span className='text-muted-foreground font-normal'>
                      — matched against live public records
                    </span>
                  </h2>
                  <p className='text-muted-foreground mt-1 text-sm leading-relaxed'>
                    {audit.icp.whatTheySell}
                  </p>
                </div>

                <div className='flex flex-wrap gap-1.5'>
                  {audit.icp.verticals.map((v) => (
                    <span
                      key={v}
                      className='border-border bg-background/80 text-foreground rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium'
                    >
                      {VERTICAL_LABELS[v]}
                    </span>
                  ))}
                </div>
              </div>

              <div className='border-border/70 mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2'>
                <div>
                  <p className='text-muted-foreground/75 font-mono text-[10px] font-medium tracking-wider uppercase'>
                    Recommended Decision Makers
                  </p>
                  <div className='mt-1.5 flex flex-wrap gap-1.5'>
                    {audit.icp.targetBuyers.map((buyer) => (
                      <span
                        key={buyer}
                        className='border-border bg-muted text-secondary-foreground rounded border px-2 py-0.5 text-xs'
                      >
                        {buyer}
                      </span>
                    ))}
                  </div>
                </div>

                <div className='flex flex-col justify-between'>
                  <p className='text-muted-foreground/75 font-mono text-[10px] font-medium tracking-wider uppercase'>
                    Outreach Angle
                  </p>
                  <div className='mt-1 flex items-start justify-between gap-2'>
                    <p className='text-secondary-foreground text-xs leading-relaxed'>
                      {audit.icp.outreachAngle}
                    </p>
                    <button
                      type='button'
                      onClick={() => void handleCopyAngle()}
                      className='border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground shrink-0 cursor-pointer rounded border px-2 py-1 font-mono text-[10px] transition-colors'
                    >
                      {copiedAngle ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Top 3 Live Matched Accounts */}
            {audit.matches.length > 0 ? (
              <div className='grid gap-4 md:grid-cols-3'>
                {audit.matches.map((item, idx) => (
                  <motion.div
                    key={item.company.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.36,
                      delay: idx * 0.08,
                      ease: [0.22, 1, 0.36, 1]
                    }}
                    className='flex'
                  >
                    <SignalAccountCard item={item} rank={idx + 1} />
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className='glass-card text-muted-foreground rounded-xl p-6 text-center text-sm'>
                No active buying windows matched yet in the Live Signal Graph. Try another domain or
                explore all open accounts in your workspace.
              </div>
            )}

            {/* Action Bar into Full Workspace */}
            <div className='glass-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs'>
              <span className='text-muted-foreground'>
                Every signal above is linked to its primary government, clinical, DNS, or GitHub
                source with full reasoning traces.
              </span>
              <div className='flex items-center gap-3'>
                <Link
                  href='/dashboard/backtest'
                  className='text-secondary-foreground hover:text-foreground font-mono font-medium'
                >
                  Run CRM Backtest →
                </Link>
                <Link
                  href='/dashboard/prospects'
                  className='bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg px-3 py-1.5 font-mono font-medium'
                >
                  Open All Prospects
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
