'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { SiteFooter } from '@/components/site-footer';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { WorkspaceNav } from '@/components/workspace-nav';
import { WaitlistCard } from '@/features/waitlist/components/waitlist-card';
import type { WorkspacePlanTier } from '@/lib/supabase/server';

interface BillingViewProps {
  workspaceId: string;
  workspaceName: string;
  planTier: WorkspacePlanTier;
  mode: 'authenticated' | 'demo_sandbox';
  email: string | null;
  activeWatcherCount: number;
  totalWatcherCount: number;
}

const PLAN_LABELS: Record<WorkspacePlanTier, { title: string; badgeClass: string }> = {
  free: {
    title: 'Sandbox · free',
    badgeClass: 'border-border bg-secondary text-secondary-foreground'
  },
  pro: {
    title: 'Design Partner · pro',
    badgeClass: 'border-signal-active/30 bg-signal-active-soft text-signal-active'
  },
  team: {
    title: 'Enterprise Wedge · team',
    badgeClass: 'border-signal-info/30 bg-signal-info-soft text-signal-info'
  }
};

const PILOT_TIERS = [
  {
    name: 'Sandbox Access',
    tierKey: 'free',
    subtitle: 'Public 60s URL audit + read-only buying-window exploration.',
    highlights: [
      'Instant public ICP domain fit check on /',
      'Read-only access to Demo Sandbox signal graph',
      'Synthetic CRM demo dataset for workflow preview'
    ]
  },
  {
    name: '30-Day Design Partner Pilot',
    tierKey: 'pro',
    highlighted: true,
    subtitle: 'Dedicated MedTech & BioPharma buying-window coverage + CRM calibration.',
    highlights: [
      'Blind temporal backtest on your anonymized Closed-Won / Lost CSV',
      'Autonomous BYOS watchers with signed Slack & webhook alerts',
      'Daily FDA 510(k), De Novo, recall & Phase 2/3 trial ingestion'
    ]
  },
  {
    name: 'Multi-Seat Team Workspace',
    tierKey: 'team',
    subtitle: 'Shared multi-tenant workspace with team RLS and custom watchlists.',
    highlights: [
      'Row-level isolated Supabase tenant workspace for RevOps & SDRs',
      'High-volume CRM lift calibration & FastMCP agent tool access',
      'Custom public-filing alerts & dedicated onboarding support'
    ]
  }
] as const;

export default function BillingView({
  workspaceId,
  workspaceName,
  planTier,
  mode,
  email,
  activeWatcherCount,
  totalWatcherCount
}: BillingViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [targetDomain, setTargetDomain] = useState('');
  const [pilotNotes, setPilotNotes] = useState(
    'Interested in a 30-day MedTech & BioPharma buying-window pilot and anonymized CRM lift calibration.'
  );

  const planMeta = PLAN_LABELS[planTier];

  function buildMailtoHref(): string {
    const subject = `SignalLedger 30-Day Pilot Upgrade Request — ${workspaceName}`;
    const bodyLines = [
      'Hi SignalLedger Team,',
      '',
      'We would like to request a 30-day Design Partner Pilot upgrade:',
      `- Workspace: ${workspaceName} (${workspaceId})`,
      `- Current plan_tier: ${planTier}`,
      `- Active Watchers: ${activeWatcherCount} active / ${totalWatcherCount} total`,
      `- Workspace Mode: ${mode}${email ? ` (${email})` : ''}`,
      targetDomain.trim() ? `- Company / Domain: ${targetDomain.trim()}` : null,
      pilotNotes.trim() ? `- Target Wedge & Notes: ${pilotNotes.trim()}` : null,
      '',
      'Please share pilot onboarding slots.'
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    return `mailto:pilots@signalledger.ai?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines)}`;
  }

  async function handleCopyRequest() {
    const summary = [
      `Workspace: ${workspaceName} (${workspaceId})`,
      `Current plan_tier: ${planTier}`,
      `Active Watchers: ${activeWatcherCount} / ${totalWatcherCount}`,
      targetDomain.trim() ? `Company Domain: ${targetDomain.trim()}` : null,
      `Notes: ${pilotNotes.trim()}`,
      'Contact: pilots@signalledger.ai'
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      toast.success('Copied pilot request summary to clipboard');
    } catch {
      toast.error('Clipboard access is unavailable in this browser context');
    }
  }

  return (
    <div
      data-surface='editorial-light'
      className='bg-background text-foreground flex min-h-screen flex-col'
    >
      <WorkspaceNav
        breadcrumb='Design Partner & Pilot Access'
        rightSlot={
          <span
            className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase ${planMeta.badgeClass}`}
          >
            plan_tier: {planTier}
          </span>
        }
      />

      <main className='relative mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6'>
        {/* Primary Glassy Workspace Status & Pilot CTA Panel */}
        <section className='glass-panel rounded-2xl p-6 sm:p-8'>
          <div className='flex flex-col justify-between gap-6 lg:flex-row lg:items-start'>
            <div className='max-w-2xl'>
              <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                Workspace Provisioning · Multi-Tenant RLS
              </p>
              <h1 className='text-foreground mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl'>
                Design Partner &amp; Pilot Access
              </h1>
              <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
                SignalLedger onboarding is currently run through white-glove 30-day design partner
                pilots focused on MedTech &amp; BioPharma commercialization windows. Review your
                active workspace allocation below and request a pilot upgrade when ready.
              </p>
            </div>

            <div className='flex shrink-0 flex-wrap items-center gap-2.5'>
              <button
                type='button'
                onClick={() => setModalOpen(true)}
                className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 cursor-pointer items-center rounded-xl px-4 font-mono text-xs font-medium transition-colors'
              >
                Request 30-Day Pilot Upgrade
              </button>
              <a
                href={buildMailtoHref()}
                className='border-border bg-card text-foreground hover:border-foreground/40 inline-flex h-10 items-center rounded-xl border px-4 font-mono text-xs font-medium transition-colors'
              >
                Email Founders ↗
              </a>
            </div>
          </div>

          {/* Active Supabase Workspace Telemetry */}
          <div className='mt-6 grid gap-4 sm:grid-cols-3'>
            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Active Workspace
              </p>
              <p className='text-foreground mt-1.5 truncate text-base font-semibold'>
                {workspaceName}
              </p>
              <p className='text-muted-foreground mt-1 truncate font-mono text-[11px]'>
                {workspaceId}
              </p>
              <p className='text-muted-foreground mt-2 font-mono text-[10px] uppercase'>
                {mode === 'authenticated'
                  ? `Authenticated${email ? ` · ${email}` : ''}`
                  : 'Demo Sandbox'}
              </p>
            </div>

            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Current Plan Tier
              </p>
              <div className='mt-2 flex items-center gap-2'>
                <span className='text-foreground font-mono text-xl font-semibold uppercase'>
                  {planTier}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${planMeta.badgeClass}`}
                >
                  {planMeta.title}
                </span>
              </div>
              <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
                Workspace tier synced from Supabase tenant configuration.
              </p>
            </div>

            <div className='glass-card rounded-xl p-4'>
              <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                Active Watchers
              </p>
              <p className='text-foreground mt-1.5 font-mono text-2xl font-semibold tabular-nums'>
                {activeWatcherCount}
                <span className='text-muted-foreground ml-1.5 text-xs font-normal'>
                  active / {totalWatcherCount} total
                </span>
              </p>
              <div className='mt-2'>
                <Link
                  href='/dashboard/watchers'
                  className='text-foreground font-mono text-[11px] underline underline-offset-4 hover:opacity-80'
                >
                  Manage BYOS Watchers →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Pilot Programs Grid */}
        <section className='mt-6 grid gap-4 md:grid-cols-3'>
          {PILOT_TIERS.map((tier) => {
            const isCurrent = tier.tierKey === planTier;
            return (
              <div
                key={tier.tierKey}
                className={`glass-card flex flex-col justify-between rounded-2xl p-5 ${
                  'highlighted' in tier && tier.highlighted ? 'ring-primary/20 ring-1' : ''
                }`}
              >
                <div>
                  <div className='flex items-center justify-between gap-2'>
                    <h2 className='text-foreground text-base font-semibold tracking-tight'>
                      {tier.name}
                    </h2>
                    {isCurrent && (
                      <span className='border-signal-active/30 bg-signal-active-soft text-signal-active rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase'>
                        Current
                      </span>
                    )}
                  </div>
                  <p className='text-muted-foreground mt-1.5 text-xs leading-relaxed'>
                    {tier.subtitle}
                  </p>
                  <ul className='border-border/70 mt-4 space-y-2 border-t pt-3 text-xs'>
                    {tier.highlights.map((item) => (
                      <li key={item} className='text-secondary-foreground flex gap-2'>
                        <span className='text-signal-active font-mono font-bold'>✓</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className='mt-5'>
                  {tier.tierKey === 'free' ? (
                    <Link
                      href='/dashboard/prospects'
                      className='border-border bg-background text-foreground hover:border-foreground/40 inline-flex h-9 w-full items-center justify-center rounded-lg border font-mono text-xs font-medium transition-colors'
                    >
                      Explore Signal Graph →
                    </Link>
                  ) : (
                    <button
                      type='button'
                      onClick={() => setModalOpen(true)}
                      className={`inline-flex h-9 w-full cursor-pointer items-center justify-center rounded-lg font-mono text-xs font-medium transition-colors ${
                        'highlighted' in tier && tier.highlighted
                          ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                          : 'border-border bg-background text-foreground hover:border-foreground/40 border'
                      }`}
                    >
                      Request Pilot Access →
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        <section className='mt-10'>
          <WaitlistCard sourcePage='/dashboard/billing' compact />
        </section>
      </main>

      <SiteFooter compact />

      {/* Pilot Upgrade Contact Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className='glass-panel border-border/80 rounded-2xl p-6 sm:max-w-lg'>
          <DialogHeader>
            <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
              30-Day Design Partner Onboarding
            </p>
            <DialogTitle className='text-foreground text-lg font-semibold'>
              Request Pilot Upgrade
            </DialogTitle>
            <DialogDescription className='text-muted-foreground text-xs'>
              Share your target MedTech or BioPharma buyer segment and we will provision your 30-day
              pilot workspace.
            </DialogDescription>
          </DialogHeader>

          <div className='border-border bg-background/80 rounded-xl border p-3 font-mono text-[11px]'>
            <div className='flex justify-between gap-2'>
              <span className='text-muted-foreground'>Workspace</span>
              <span className='text-foreground truncate font-medium'>
                {workspaceName} ({workspaceId})
              </span>
            </div>
            <div className='mt-1 flex justify-between gap-2'>
              <span className='text-muted-foreground'>Current plan_tier</span>
              <span className='text-foreground font-medium uppercase'>{planTier}</span>
            </div>
            <div className='mt-1 flex justify-between gap-2'>
              <span className='text-muted-foreground'>Active Watchers</span>
              <span className='text-foreground font-medium'>
                {activeWatcherCount} active / {totalWatcherCount} total
              </span>
            </div>
          </div>

          <div className='space-y-3'>
            <div>
              <label
                htmlFor='pilot-company-domain'
                className='text-muted-foreground block font-mono text-[11px] uppercase'
              >
                Company Domain (optional)
              </label>
              <input
                id='pilot-company-domain'
                type='text'
                value={targetDomain}
                onChange={(e) => setTargetDomain(e.target.value)}
                placeholder='e.g. acmemedtech.com'
                className='border-input bg-background text-foreground focus:border-ring mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none'
              />
            </div>

            <div>
              <label
                htmlFor='pilot-notes'
                className='text-muted-foreground block font-mono text-[11px] uppercase'
              >
                Target Buyer Wedge &amp; CRM Volume
              </label>
              <textarea
                id='pilot-notes'
                rows={3}
                value={pilotNotes}
                onChange={(e) => setPilotNotes(e.target.value)}
                className='border-input bg-background text-foreground focus:border-ring mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none'
              />
            </div>
          </div>

          <div className='flex flex-wrap items-center justify-end gap-2.5 pt-2'>
            <button
              type='button'
              onClick={() => void handleCopyRequest()}
              className='border-border bg-background text-foreground hover:border-foreground/40 inline-flex h-9 cursor-pointer items-center rounded-xl border px-3.5 font-mono text-xs font-medium transition-colors'
            >
              Copy Request Details
            </button>
            <a
              href={buildMailtoHref()}
              className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center rounded-xl px-4 font-mono text-xs font-medium transition-colors'
            >
              Send via Email (pilots@signalledger.ai) ↗
            </a>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
