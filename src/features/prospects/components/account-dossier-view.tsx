'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { WorkspaceNav } from '@/components/workspace-nav';
import {
  WarningLetterDetails,
  WarningLetterRemediationPill
} from '@/components/warning-letter-badges';
import { downloadProspectsCsv } from '@/lib/download-csv';
import {
  formatShortMonospaceDate,
  formatSignalLabel,
  VERTICAL_LABELS
} from '@/features/audit/types';
import type { AccountDossierResponse } from '../queries';
import { ContactsCard } from './contacts-card';
import { ExecutiveBriefPanel } from './executive-brief-panel';
import type { Vertical } from '@/lib/db/types';

interface AccountDossierViewProps {
  dossier: AccountDossierResponse;
}

function buildRoleOutreachDraft(
  dossier: AccountDossierResponse,
  role: string,
  personName?: string | null
): { subject: string; body: string } {
  const { company, primaryWindow, signals } = dossier;
  const topSignal = signals[0];
  const triggerLine = topSignal
    ? `${topSignal.title} (${formatShortMonospaceDate(topSignal.eventDate)})`
    : 'your recent operational expansion';

  const subject = `${company.canonicalName} — timing around ${
    topSignal ? formatSignalLabel(topSignal.signalType) : 'upcoming rollout'
  }`;

  const firstName = personName?.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName
    ? `Hi ${firstName},`
    : `Hi ${role.split(' ')[0] === 'VP' || role.split(' ')[0] === 'Chief' ? 'there' : 'team'},`;

  const body = [
    greeting,
    '',
    `Noticed ${company.canonicalName} recently logged ${triggerLine}.`,
    '',
    primaryWindow
      ? `Based on similar rollouts across ${VERTICAL_LABELS[company.vertical]}, ${primaryWindow.whyNow.charAt(0).toLowerCase()}${primaryWindow.whyNow.slice(1)}`
      : 'Teams hitting this operational milestone usually lock down vendor architecture within the next 60–90 days.',
    '',
    `As ${role}, are you currently evaluating tooling to support this window—or is someone else on your team owning execution?`
  ].join('\n');

  return { subject, body };
}

function extractSourceHost(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'primary-record';
  }
}

const VERTICAL_PILL_CLASSES = {
  healthcare: 'vertical-pill-healthcare',
  tech_infra: 'vertical-pill-tech_infra',
  public_infra: 'vertical-pill-public_infra'
} as const;

function getSignalCategoryStyle(vertical: Vertical): string {
  return VERTICAL_PILL_CLASSES[vertical];
}

export function AccountDossierView({ dossier }: AccountDossierViewProps) {
  const { company, aliases, signals, primaryWindow, timeline, traces } = dossier;
  const [rightTab, setRightTab] = useState<'committee' | 'trace'>('committee');
  const [citedOnly, setCitedOnly] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const roles = primaryWindow?.decisionMakerRoles ?? ['VP of Operations'];
  const [selectedRole, setSelectedRole] = useState(roles[0] ?? 'VP of Operations');
  const [selectedPersonName, setSelectedPersonName] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const citedIdSet = new Set(primaryWindow?.citedEventIds ?? []);
  const displayedSignals = citedOnly ? signals.filter((s) => citedIdSet.has(s.id)) : signals;

  const outreach = buildRoleOutreachDraft(dossier, selectedRole, selectedPersonName);
  const location = [company.hqCity, company.hqState].filter(Boolean).join(', ');

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore restricted clipboard errors
    }
  }

  return (
    <>
      <div
        data-surface='editorial-light'
        className={`bg-background text-foreground min-h-screen ${briefOpen ? 'print:hidden' : ''}`}
      >
        <WorkspaceNav
          breadcrumb={company.canonicalName}
          rightSlot={
            <div className='flex items-center gap-2 font-mono text-xs'>
              <a
                href={`/api/prospects/${encodeURIComponent(company.id)}`}
                target='_blank'
                rel='noreferrer'
                className='border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground hidden rounded-lg border px-2.5 py-1.5 sm:inline-block'
              >
                Export Dossier ↗
              </a>
              <button
                type='button'
                disabled={exportingCsv}
                onClick={async () => {
                  setExportingCsv(true);
                  await downloadProspectsCsv({ companyId: company.id }, company.canonicalName);
                  setExportingCsv(false);
                }}
                className='border-border bg-card text-foreground hover:border-primary cursor-pointer rounded-lg border px-2.5 py-1.5 transition-colors disabled:opacity-50'
              >
                {exportingCsv ? 'Exporting...' : 'Export CSV (Clay / HubSpot)'}
              </button>
              <button
                type='button'
                onClick={() => setBriefOpen(true)}
                className='bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer rounded-lg px-3 py-1.5 transition-colors'
              >
                Pre-Call Brief (PDF / MD)
              </button>
            </div>
          }
        />

        <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
          {/* Account Header Card */}
          <section className='glass-card rounded-2xl p-6'>
            <div className='flex flex-col justify-between gap-4 lg:flex-row lg:items-start'>
              <div>
                <div className='flex flex-wrap items-center gap-2'>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] tracking-wider uppercase ${getSignalCategoryStyle(company.vertical)}`}
                  >
                    {VERTICAL_LABELS[company.vertical]}
                  </span>
                  {company.ueiOrEin && (
                    <span className='border-border bg-card text-muted-foreground rounded border px-2 py-0.5 font-mono text-[10px]'>
                      UEI: {company.ueiOrEin}
                    </span>
                  )}
                  <span className='text-muted-foreground/75 font-mono text-[11px]'>
                    ID: {company.id}
                  </span>
                </div>

                <h1 className='text-foreground mt-2.5 text-2xl font-semibold tracking-tight sm:text-3xl'>
                  {company.canonicalName}
                </h1>

                <div className='text-muted-foreground mt-1.5 flex flex-wrap items-center gap-3 font-mono text-xs'>
                  {company.domain && (
                    <a
                      href={`https://${company.domain}`}
                      target='_blank'
                      rel='noreferrer'
                      className='text-foreground hover:underline'
                    >
                      {company.domain} ↗
                    </a>
                  )}
                  {location && <span>{location}</span>}
                  <span>
                    {signals.length} verified record{signals.length === 1 ? '' : 's'}
                  </span>
                  <span>
                    {aliases.length} resolved alias{aliases.length === 1 ? '' : 'es'}
                  </span>
                </div>
              </div>

              {primaryWindow && (
                <div className='border-border bg-background flex shrink-0 items-center gap-4 rounded-xl border px-4 py-3'>
                  <div>
                    <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                      Confidence
                    </p>
                    <p className='text-foreground font-mono text-2xl font-semibold tabular-nums'>
                      {Math.round(primaryWindow.confidenceScore * 100)}%
                    </p>
                  </div>
                  <div className='bg-border h-9 w-px' />
                  <div>
                    <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                      Status
                    </p>
                    <p className='text-signal-active mt-0.5 flex items-center gap-1.5 font-mono text-xs font-semibold uppercase'>
                      <span className='bg-signal-active h-2 w-2 rounded-full' />
                      {primaryWindow.status}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Clean-Style Buying-Window Countdown Bar */}
            {primaryWindow && timeline && (
              <div className='border-border bg-background mt-6 rounded-xl border p-4'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <span className='text-foreground font-mono text-xs font-semibold'>
                    Contact Window ·{' '}
                    {timeline.daysRemaining > 0
                      ? `${timeline.daysRemaining} days left`
                      : 'Window elapsed'}
                  </span>
                  <span className='text-muted-foreground font-mono text-[11px]'>
                    {timeline.progressPct}% through {timeline.totalDays}-day budget cycle
                  </span>
                </div>

                <div className='bg-secondary mt-3 h-2 w-full overflow-hidden rounded-full'>
                  <div
                    className={`h-full rounded-full transition-all ${
                      timeline.isUrgent ? 'bg-signal-warn' : 'bg-primary'
                    }`}
                    style={{ width: `${Math.max(4, timeline.progressPct)}%` }}
                  />
                </div>

                <div className='text-muted-foreground mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]'>
                  <span>
                    Trigger opened:{' '}
                    <strong className='text-foreground'>
                      {formatShortMonospaceDate(primaryWindow.windowOpenDate)}
                    </strong>
                  </span>
                  <span>Today ({timeline.elapsedDays}d elapsed)</span>
                  <span>
                    Window closes:{' '}
                    <strong className='text-foreground'>
                      {formatShortMonospaceDate(primaryWindow.windowCloseDate)}
                    </strong>
                  </span>
                </div>

                <p className='border-border/80 text-foreground/90 mt-3 border-t pt-3 text-sm leading-relaxed'>
                  <span className='text-muted-foreground font-mono text-[11px] font-semibold tracking-wider uppercase'>
                    Why Now:{' '}
                  </span>
                  {primaryWindow.whyNow}
                </p>
              </div>
            )}
          </section>

          {/* Two-Column Core Dossier Layout */}
          <div className='mt-6 grid gap-6 lg:grid-cols-12'>
            {/* Left 7 Columns: Chronological Signal Evidence Rail + Entity Resolution Aliases */}
            <div className='space-y-6 lg:col-span-7'>
              <section className='glass-card rounded-2xl p-6'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div>
                    <h2 className='text-foreground text-base font-semibold tracking-tight'>
                      Signal Evidence Rail
                    </h2>
                    <p className='text-muted-foreground mt-0.5 text-xs'>
                      Chronological verified triggers anchored to immutable external registries.
                    </p>
                  </div>

                  <label className='text-muted-foreground inline-flex cursor-pointer items-center gap-2 font-mono text-[11px] tabular-nums'>
                    <input
                      type='checkbox'
                      checked={citedOnly}
                      onChange={(e) => setCitedOnly(e.target.checked)}
                      className='border-input rounded'
                    />
                    Cited in window only ({dossier.citedSignalCount})
                  </label>
                </div>

                <ol className='border-border/90 relative mt-6 space-y-5 border-l-2 pl-6'>
                  {displayedSignals.map((sig, idx) => {
                    const isCited = citedIdSet.has(sig.id);
                    const isWarningLetter = sig.signalType === 'fda_warning_letter';
                    const sourceHost = extractSourceHost(sig.sourceUrl);
                    return (
                      <li
                        key={sig.id}
                        className='border-border/80 bg-background/85 relative rounded-xl border p-4 shadow-xs transition-colors hover:bg-card'
                      >
                        <span
                          className={`ring-background absolute top-5 -left-[31px] h-3.5 w-3.5 rounded-full border-2 ring-4 ${
                            isWarningLetter
                              ? 'border-destructive bg-destructive'
                              : idx === 0 && isCited
                                ? 'border-signal-active bg-signal-active'
                                : isCited
                                  ? 'border-primary bg-primary'
                                  : 'border-muted-foreground/50 bg-card'
                          }`}
                        />

                        <div className='flex flex-wrap items-center justify-between gap-2'>
                          <div className='flex flex-wrap items-center gap-2'>
                            <span className='border-border bg-card text-foreground rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums'>
                              {formatShortMonospaceDate(sig.eventDate)}
                            </span>
                            {isWarningLetter ? (
                              <WarningLetterRemediationPill
                                urgency={sig.warningMetadata?.remediationUrgency}
                              />
                            ) : (
                              <span className='text-muted-foreground font-mono text-[11px] tracking-wide uppercase'>
                                {formatSignalLabel(sig.signalType)}
                              </span>
                            )}
                            {isCited && (
                              <span className='bg-signal-active-soft text-signal-active rounded px-1.5 py-0.5 font-mono text-[10px] font-medium'>
                                CITED TRIGGER
                              </span>
                            )}
                          </div>

                          <span className='border-border bg-card text-muted-foreground rounded-full border px-2 py-0.5 font-mono text-[10px]'>
                            {sourceHost}
                          </span>
                        </div>

                        <h3 className='text-foreground mt-2.5 text-sm font-semibold leading-snug'>
                          {sig.title}
                        </h3>
                        <p className='text-secondary-foreground mt-1.5 text-xs leading-relaxed'>
                          {sig.summary}
                        </p>

                        {isWarningLetter && (
                          <WarningLetterDetails
                            meta={sig.warningMetadata}
                            sourceUrl={sig.sourceUrl}
                          />
                        )}

                        <div className='border-border/70 mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5'>
                          <a
                            href={sig.sourceUrl}
                            target='_blank'
                            rel='noreferrer'
                            className='text-foreground truncate font-mono text-[11px] font-medium hover:underline'
                          >
                            {isWarningLetter
                              ? 'Read FDA Warning Letter ↗'
                              : 'Verify primary record ↗'}
                          </a>
                          <span className='text-muted-foreground/75 font-mono text-[10px] tabular-nums'>
                            {sig.id} · ingested {sig.ingestedAt.slice(0, 10)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              {/* Resolved Aliases (Entity Resolution Transparency) */}
              {aliases.length > 0 && (
                <section className='border-border bg-card rounded-2xl border p-5'>
                  <h2 className='text-foreground text-sm font-semibold tracking-tight'>
                    Entity Resolution Graph ({aliases.length} Alias
                    {aliases.length === 1 ? '' : 'es'})
                  </h2>
                  <p className='text-muted-foreground mt-0.5 text-xs'>
                    Raw legal names and facility records consolidated under this canonical entity.
                  </p>

                  <div className='divide-border/70 border-border mt-3.5 divide-y rounded-xl border'>
                    {aliases.map((alias) => (
                      <div
                        key={alias.id}
                        className='flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs'
                      >
                        <div>
                          <span className='text-foreground font-medium'>{alias.rawName}</span>
                          {alias.rawAddress && (
                            <span className='text-muted-foreground ml-2 font-mono text-[11px]'>
                              · {alias.rawAddress}
                            </span>
                          )}
                        </div>
                        <div className='text-muted-foreground flex items-center gap-2 font-mono text-[11px]'>
                          <span>{alias.sourceSystem}</span>
                          <span className='bg-secondary text-foreground rounded px-1.5 py-0.5'>
                            {Math.round(alias.matchConfidence * 100)}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>

            {/* Right 5 Columns: Buying Committee vs. Reasoning Trace Audit Tab */}
            <aside className='lg:col-span-5'>
              <div className='glass-panel sticky top-20 rounded-2xl p-5'>
                {/* Tab Switcher */}
                <div className='border-border bg-background/80 grid grid-cols-2 rounded-xl border p-1 font-mono text-xs'>
                  <button
                    type='button'
                    onClick={() => setRightTab('committee')}
                    className={`relative cursor-pointer rounded-lg py-2 font-medium transition-colors ${
                      rightTab === 'committee'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {rightTab === 'committee' && (
                      <motion.span
                        layoutId='dossier-tab-pill'
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className='absolute inset-0 rounded-lg bg-primary'
                      />
                    )}
                    <span className='relative z-10'>Buying Committee</span>
                  </button>
                  <button
                    type='button'
                    onClick={() => setRightTab('trace')}
                    className={`relative cursor-pointer rounded-lg py-2 font-medium transition-colors ${
                      rightTab === 'trace'
                        ? 'text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {rightTab === 'trace' && (
                      <motion.span
                        layoutId='dossier-tab-pill'
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className='absolute inset-0 rounded-lg bg-primary'
                      />
                    )}
                    <span className='relative z-10'>Reasoning Trace ({traces.length})</span>
                  </button>
                </div>

                {rightTab === 'committee' ? (
                  <div className='mt-5 space-y-4'>
                    <div>
                      <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                        Multi-Thread Decision Makers
                      </p>
                      <div className='mt-2 flex flex-wrap gap-1.5'>
                        {roles.map((role) => (
                          <button
                            key={role}
                            type='button'
                            onClick={() => {
                              setSelectedRole(role);
                              setSelectedPersonName(null);
                            }}
                            className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              selectedRole === role
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-background text-foreground/90 hover:border-foreground/40'
                            }`}
                          >
                            {role}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ContactsCard
                      companyId={company.id}
                      onSelectContact={(role, personName) => {
                        setSelectedRole(role);
                        setSelectedPersonName(personName ?? null);
                      }}
                    />

                    {/* Evidence-Backed Outreach Draft */}
                    <div className='border-border bg-background rounded-xl border p-4'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                          Drafted for {selectedPersonName ? `${selectedPersonName} · ` : ''}
                          {selectedRole}
                        </span>
                        <button
                          type='button'
                          onClick={() => {
                            void copyText(
                              'draft',
                              `Subject: ${outreach.subject}\n\n${outreach.body}`
                            );
                            toast.success('Outreach draft copied to clipboard');
                          }}
                          className='border-border bg-card text-secondary-foreground hover:border-primary cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px]'
                        >
                          {copiedKey === 'draft' ? 'Copied' : 'Copy Draft'}
                        </button>
                      </div>

                      <p className='text-foreground mt-2.5 font-mono text-xs font-semibold'>
                        Subject: {outreach.subject}
                      </p>
                      <pre className='text-secondary-foreground mt-2 font-sans text-xs leading-relaxed whitespace-pre-wrap'>
                        {outreach.body}
                      </pre>
                    </div>

                    {/* FastMCP Agent Callout */}
                    <div className='border-border bg-card rounded-xl border p-3.5'>
                      <div className='flex items-center justify-between'>
                        <span className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                          MCP Tool Query
                        </span>
                        <button
                          type='button'
                          onClick={() => {
                            void copyText('mcp', `get_account_dossier(company_id="${company.id}")`);
                            toast.success('MCP query snippet copied');
                          }}
                          className='text-muted-foreground hover:text-foreground cursor-pointer font-mono text-[10px]'
                        >
                          {copiedKey === 'mcp' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <code className='bg-primary text-primary-foreground mt-1.5 block overflow-x-auto rounded px-2.5 py-2 font-mono text-[11px]'>
                        get_account_dossier(company_id=&quot;{company.id}&quot;)
                      </code>
                    </div>
                  </div>
                ) : (
                  <div className='mt-5 space-y-4'>
                    <p className='text-muted-foreground text-xs leading-relaxed'>
                      Full enterprise audit log proving zero hallucinated dates or records. Every
                      prediction stores its model version, exact input IDs, and SignalLedger AI
                      reasoning chain.
                    </p>

                    {traces.length > 0 ? (
                      traces.map((trace) => (
                        <div
                          key={trace.id}
                          className='border-border bg-background rounded-xl border p-4'
                        >
                          <div className='flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]'>
                            <span className='bg-primary text-primary-foreground rounded px-2 py-0.5'>
                              {trace.modelVersion}
                            </span>
                            <span className='text-muted-foreground'>
                              {trace.tokenCount} tokens · {trace.createdAt}
                            </span>
                          </div>

                          <div className='mt-3'>
                            <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                              Cited Input Event IDs ({trace.inputEventIds.length})
                            </p>
                            <div className='mt-1.5 flex flex-wrap gap-1'>
                              {trace.inputEventIds.map((eid) => (
                                <span
                                  key={eid}
                                  className='border-border bg-card text-secondary-foreground rounded border px-1.5 py-0.5 font-mono text-[10px]'
                                >
                                  {eid}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className='mt-3'>
                            <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                              Step-by-Step Synthesis Logic
                            </p>
                            <pre className='border-border bg-card text-foreground/90 mt-1.5 rounded-lg border p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap'>
                              {trace.stepByStepLogic}
                            </pre>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className='border-border bg-background text-muted-foreground rounded-xl border p-4 text-xs'>
                        No reasoning traces recorded for this account yet.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </main>
      </div>

      <ExecutiveBriefPanel
        companyId={company.id}
        companyName={company.canonicalName}
        open={briefOpen}
        onClose={() => setBriefOpen(false)}
      />
    </>
  );
}
