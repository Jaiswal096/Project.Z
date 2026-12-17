'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { WorkspaceNav } from '@/components/workspace-nav';
import type { ProspectListItem } from '@/lib/db/types';
import {
  formatShortMonospaceDate,
  formatSignalLabel,
  VERTICAL_LABELS
} from '@/features/audit/types';

interface IntegrationsPanelProps {
  accounts: ProspectListItem[];
  repoRootPath: string;
}

interface DispatchReceipt {
  id: string;
  at: string;
  channel: 'slack' | 'webhook';
  mode: 'dry_run' | 'live';
  companyName: string;
  httpStatus: number;
  latencyMs: number;
  signature: string;
  payload: unknown;
}

export function IntegrationsPanel({ accounts, repoRootPath }: IntegrationsPanelProps) {
  const baseId = useId();
  const accountSelectId = `${baseId}-account`;
  const targetUrlInputId = `${baseId}-target-url`;
  const signingSecretInputId = `${baseId}-signing-secret`;
  const [selectedId, setSelectedId] = useState(accounts[0]?.company.id ?? '');
  const [channel, setChannel] = useState<'slack' | 'webhook'>('slack');
  const [targetUrl, setTargetUrl] = useState('');
  const [signingSecret, setSigningSecret] = useState('whsec_local_demo_2026');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<DispatchReceipt[]>([]);
  const [copiedMcp, setCopiedMcp] = useState(false);

  const selected = accounts.find((a) => a.company.id === selectedId) ?? accounts[0] ?? null;

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'revenue-intel': {
          command: 'uv',
          args: [
            'run',
            '--project',
            `${repoRootPath}/pipeline`,
            'python',
            `${repoRootPath}/mcp_server/server.py`
          ]
        }
      }
    },
    null,
    2
  );

  async function triggerDispatch(dryRun: boolean) {
    if (!selected) return;
    setSending(true);
    setError(null);

    try {
      const resp = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          companyId: selected.company.id,
          targetUrl: dryRun ? '' : targetUrl.trim(),
          signingSecret: signingSecret.trim(),
          dryRun
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        const message = data?.error ?? 'Dispatch failed.';
        setError(message);
        toast.error(message);
        return;
      }

      setReceipts((prev) => [
        {
          id: `${Date.now()}`,
          at: new Date().toLocaleTimeString(),
          channel,
          mode: data.mode,
          companyName: selected.company.canonicalName,
          httpStatus: data.httpStatus,
          latencyMs: data.latencyMs,
          signature: data.signature,
          payload: data.payload
        },
        ...prev.slice(0, 7)
      ]);
      toast.success(
        `${dryRun ? 'Dry-run payload compiled' : 'Signed alert delivered'} · HTTP ${data.httpStatus}`
      );
    } catch {
      setError('Network error while dispatching alert.');
      toast.error('Network error while dispatching alert.');
    } finally {
      setSending(false);
    }
  }

  async function copyMcpConfig() {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopiedMcp(true);
      toast.success('FastMCP JSON config copied to clipboard');
      setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      toast.error('Clipboard access blocked in this browser');
    }
  }

  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <WorkspaceNav
        rightSlot={
          <span className='text-muted-foreground font-mono text-[11px]'>
            HMAC-SHA256 Signed · FastMCP Ready
          </span>
        }
      />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='max-w-3xl'>
          <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
            Distribution &amp; Agent Infrastructure
          </p>
          <h1 className='text-foreground mt-1 text-2xl font-semibold tracking-tight'>
            Slack #signals, Signed Webhooks &amp; FastMCP
          </h1>
          <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
            Deliver live buying windows into Slack for human sales reps, stream HMAC-signed JSON
            events into Clay/n8n/Zapier, or connect autonomous agents straight to our local FastMCP
            server.
          </p>
        </div>

        <div className='mt-7 grid gap-6 lg:grid-cols-12'>
          {/* Left 6 Cols: Interactive Dispatcher */}
          <section className='glass-panel rounded-2xl p-6 lg:col-span-6'>
            <div className='flex items-center justify-between'>
              <h2 className='text-foreground text-base font-semibold tracking-tight'>
                Test Live Alert Dispatch
              </h2>
              <div className='border-border bg-background/80 inline-flex rounded-lg border p-0.5 font-mono text-[11px]'>
                <button
                  type='button'
                  onClick={() => setChannel('slack')}
                  className={`relative cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    channel === 'slack' ? 'text-primary-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {channel === 'slack' && (
                    <motion.span
                      layoutId='alert-channel-pill'
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      className='absolute inset-0 rounded-md bg-primary'
                    />
                  )}
                  <span className='relative z-10'>Slack Block Kit</span>
                </button>
                <button
                  type='button'
                  onClick={() => setChannel('webhook')}
                  className={`relative cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    channel === 'webhook' ? 'text-primary-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {channel === 'webhook' && (
                    <motion.span
                      layoutId='alert-channel-pill'
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      className='absolute inset-0 rounded-md bg-primary'
                    />
                  )}
                  <span className='relative z-10'>JSON Webhook</span>
                </button>
              </div>
            </div>

            <div className='mt-5 space-y-4'>
              <div>
                <label
                  htmlFor={accountSelectId}
                  className='text-muted-foreground block font-mono text-[10px] tracking-wider uppercase'
                >
                  Select Live Account From Graph
                </label>
                <select
                  id={accountSelectId}
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className='border-border bg-background text-foreground focus:border-primary focus:bg-card mt-1.5 h-10 w-full rounded-xl border px-3 text-xs focus:outline-none'
                >
                  {accounts.map((acc) => (
                    <option key={acc.company.id} value={acc.company.id}>
                      {acc.company.canonicalName} —{' '}
                      {Math.round(acc.activeWindow.confidenceScore * 100)}% (
                      {VERTICAL_LABELS[acc.company.vertical]})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={targetUrlInputId}
                  className='text-muted-foreground block font-mono text-[10px] tracking-wider uppercase'
                >
                  {channel === 'slack'
                    ? 'Slack Incoming Webhook URL (optional for dry-run)'
                    : 'Clay / n8n / Zapier HTTPS Endpoint (optional for dry-run)'}
                </label>
                <input
                  id={targetUrlInputId}
                  type='url'
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder={
                    channel === 'slack'
                      ? 'https://hooks.slack.com/services/T000/B000/XXXX'
                      : 'https://api.clay.com/v3/sources/webhook/...'
                  }
                  className='border-border bg-background text-foreground placeholder:text-muted-foreground/75 focus:border-primary focus:bg-card mt-1.5 h-10 w-full rounded-xl border px-3 font-mono text-xs focus:outline-none'
                />
              </div>

              {channel === 'webhook' && (
                <div>
                  <label
                    htmlFor={signingSecretInputId}
                    className='text-muted-foreground block font-mono text-[10px] tracking-wider uppercase'
                  >
                    HMAC-SHA256 Signing Secret
                  </label>
                  <input
                    id={signingSecretInputId}
                    type='text'
                    value={signingSecret}
                    onChange={(e) => setSigningSecret(e.target.value)}
                    className='border-border bg-background text-foreground focus:border-primary focus:bg-card mt-1.5 h-10 w-full rounded-xl border px-3 font-mono text-xs focus:outline-none'
                  />
                </div>
              )}

              {error && (
                <div className='border-destructive/30 bg-destructive/10 text-destructive rounded-xl border px-3.5 py-2.5 text-xs'>
                  {error}
                </div>
              )}

              <div className='flex flex-wrap items-center gap-2.5 pt-1'>
                <button
                  type='button'
                  disabled={sending || !selected}
                  onClick={() => void triggerDispatch(true)}
                  className='bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer rounded-xl px-4 py-2.5 font-mono text-xs font-medium disabled:opacity-50'
                >
                  {sending ? 'Dispatching...' : 'Run Local Dry-Run Preview'}
                </button>

                <button
                  type='button'
                  disabled={sending || !selected || !targetUrl.trim()}
                  onClick={() => void triggerDispatch(false)}
                  className='border-input bg-card text-foreground hover:border-primary cursor-pointer rounded-xl border px-4 py-2.5 font-mono text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40'
                >
                  Send Live POST →
                </button>
              </div>
            </div>

            {/* Dispatch Receipt Log */}
            {receipts.length > 0 && (
              <div className='border-border mt-6 border-t pt-5'>
                <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                  Latest Dispatch Receipt ({receipts[0].channel} · {receipts[0].mode})
                </p>
                <div className='mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px]'>
                  <span className='bg-signal-active-soft text-signal-active rounded px-2 py-0.5'>
                    HTTP {receipts[0].httpStatus}
                  </span>
                  <span className='text-muted-foreground'>{receipts[0].latencyMs}ms</span>
                  <span className='text-muted-foreground truncate'>
                    sig: {receipts[0].signature.slice(0, 26)}...
                  </span>
                </div>
                <pre className='border-border bg-primary text-primary-foreground mt-3 max-h-60 overflow-auto rounded-xl border p-3.5 font-mono text-[11px] leading-relaxed'>
                  {JSON.stringify(receipts[0].payload, null, 2)}
                </pre>
              </div>
            )}
          </section>

          {/* Right 6 Cols: Live #signals Slack Card Preview + FastMCP Config */}
          <div className='space-y-6 lg:col-span-6'>
            {selected && (
              <section className='glass-card rounded-2xl p-6'>
                <div className='border-border/70 flex items-center justify-between border-b pb-3'>
                  <div className='flex items-center gap-2'>
                    <span className='text-foreground font-mono text-xs font-semibold'>
                      # signals
                    </span>
                    <span className='bg-secondary text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[10px]'>
                      Slack Preview
                    </span>
                  </div>
                  <span className='text-muted-foreground/75 font-mono text-[10px]'>
                    Daily 8:30 AM drop
                  </span>
                </div>

                <div className='mt-4 flex gap-3'>
                  <div className='bg-primary text-primary-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold'>
                    S
                  </div>
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-2'>
                      <span className='text-foreground text-xs font-semibold'>
                        SignalLedger Bot
                      </span>
                      <span className='bg-secondary text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[9px] uppercase'>
                        APP
                      </span>
                      <span className='text-muted-foreground/75 font-mono text-[10px]'>
                        Today 8:30 AM
                      </span>
                    </div>

                    <div className='border-l-primary border-border bg-background mt-2 rounded-xl border border-l-4 p-3.5'>
                      <p className='text-foreground text-sm font-semibold'>
                        Buying Window Open: {selected.company.canonicalName}
                      </p>
                      <p className='text-muted-foreground mt-0.5 font-mono text-[11px]'>
                        {VERTICAL_LABELS[selected.company.vertical]} ·{' '}
                        {Math.round(selected.activeWindow.confidenceScore * 100)}% confidence ·
                        closes {formatShortMonospaceDate(selected.activeWindow.windowCloseDate)}
                      </p>

                      <p className='text-foreground/90 mt-2.5 text-xs leading-relaxed'>
                        {selected.activeWindow.whyNow}
                      </p>

                      <ul className='text-secondary-foreground mt-2.5 space-y-1 text-xs'>
                        {selected.recentSignals.slice(0, 2).map((sig) => (
                          <li key={sig.id} className='truncate'>
                            •{' '}
                            <span className='text-muted-foreground font-mono text-[10px]'>
                              {formatShortMonospaceDate(sig.eventDate)}
                            </span>{' '}
                            <strong>{formatSignalLabel(sig.signalType)}</strong> —{' '}
                            <a
                              href={sig.sourceUrl}
                              target='_blank'
                              rel='noreferrer'
                              className='hover:text-foreground underline'
                            >
                              {sig.title}
                            </a>
                          </li>
                        ))}
                      </ul>

                      <div className='border-border/80 mt-3 flex items-center justify-between border-t pt-2.5 text-xs'>
                        <span className='text-muted-foreground'>
                          Target:{' '}
                          {selected.activeWindow.decisionMakerRoles[0] ?? 'VP of Operations'}
                        </span>
                        <Link
                          href={`/dashboard/prospects/${encodeURIComponent(selected.company.id)}`}
                          className='text-foreground font-mono font-medium hover:underline'
                        >
                          Open Dossier →
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* FastMCP Agent Connection Block */}
            <section className='glass-card rounded-2xl p-6'>
              <div className='flex items-center justify-between gap-2'>
                <div>
                  <h2 className='text-foreground text-base font-semibold tracking-tight'>
                    FastMCP Agent Server
                  </h2>
                  <p className='text-muted-foreground mt-0.5 text-xs'>
                    Exposes 4 live tools to Claude, Codex, Antigravity, or custom AI SDRs.
                  </p>
                </div>
                <button
                  type='button'
                  onClick={() => void copyMcpConfig()}
                  className='border-border text-secondary-foreground hover:border-primary cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px]'
                >
                  {copiedMcp ? 'Copied' : 'Copy JSON'}
                </button>
              </div>

              <div className='mt-3 flex flex-wrap gap-1.5 font-mono text-[10px]'>
                {[
                  'search_buying_windows',
                  'get_account_dossier',
                  'get_reasoning_trace',
                  'get_market_pulse'
                ].map((tool) => (
                  <span
                    key={tool}
                    className='border-border bg-background text-foreground/90 rounded border px-2 py-0.5'
                  >
                    {tool}()
                  </span>
                ))}
              </div>

              <pre className='bg-primary text-primary-foreground mt-3 overflow-x-auto rounded-xl p-3.5 font-mono text-[11px] leading-relaxed'>
                {mcpSnippet}
              </pre>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
