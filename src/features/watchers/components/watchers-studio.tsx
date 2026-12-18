'use client';

import { type SubmitEvent, useId, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { WorkspaceNav } from '@/components/workspace-nav';
import type {
  WatcherEvaluationResult,
  WatcherRuleRecord,
  WatcherRuleSpec
} from '@/lib/db/watchers';
import {
  formatShortMonospaceDate,
  formatSignalLabel,
  VERTICAL_LABELS
} from '@/features/audit/types';

interface WatchersStudioProps {
  initialRules: WatcherRuleRecord[];
}

const EXAMPLE_PROMPTS = [
  'Alert me when MedTech accounts get an FDA 510(k) clearance, De Novo grant, or PMA approval with >= 80% confidence',
  'Watch BioPharma sponsors running Phase 3 clinical trials updated in the last 60 days',
  'Track medical device Class I/II recalls or CGMP enforcement actions in CA, MA, or MN'
];

export function WatchersStudio({ initialRules }: WatchersStudioProps) {
  const [rules, setRules] = useState<WatcherRuleRecord[]>(initialRules);
  const [prompt, setPrompt] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [deliveryChannel, setDeliveryChannel] = useState<'none' | 'slack' | 'webhook'>('none');
  const [deliveryTarget, setDeliveryTarget] = useState('');

  const [compiling, setCompiling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [compilerMode, setCompilerMode] = useState<string | null>(null);
  const [compiledSpec, setCompiledSpec] = useState<WatcherRuleSpec | null>(null);
  const [previewEval, setPreviewEval] = useState<WatcherEvaluationResult | null>(null);
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);
  const [inlineTestRuleId, setInlineTestRuleId] = useState<string | null>(null);
  const [inlineTestUrl, setInlineTestUrl] = useState('');

  const promptInputId = useId();
  const ruleNameInputId = useId();
  const channelSelectId = useId();
  const targetUrlInputId = useId();

  async function handleCompile(targetPrompt: string) {
    const trimmed = targetPrompt.trim();
    if (trimmed.length < 5) {
      setError('Describe what buying signal you want to watch (at least 5 characters).');
      return;
    }

    setPrompt(trimmed);
    setCompiling(true);
    setError(null);

    try {
      const resp = await fetch('/api/watchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'compile', prompt: trimmed })
      });
      const data = await resp.json();
      if (!resp.ok) {
        const message = data?.error ?? 'Failed to compile watcher rule.';
        setError(message);
        toast.error(message);
        return;
      }

      setCompilerMode(data.compilerMode);
      setRuleName(data.suggestedName);
      setCompiledSpec(data.spec as WatcherRuleSpec);
      setPreviewEval(data.evaluation as WatcherEvaluationResult);
      toast.success(
        `Compiled AST · ${(data.evaluation as WatcherEvaluationResult).totalMatches} matching windows`
      );
    } catch {
      setError('Network error while compiling rule.');
      toast.error('Network error while compiling rule.');
    } finally {
      setCompiling(false);
    }
  }

  function onSubmitCompile(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void handleCompile(prompt);
  }

  async function handleSaveWatcher() {
    if (!compiledSpec || !prompt.trim()) return;
    setSaving(true);
    setError(null);

    try {
      const resp = await fetch('/api/watchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          prompt: prompt.trim(),
          name: ruleName.trim() || prompt.trim().slice(0, 60),
          spec: compiledSpec,
          deliveryChannel,
          deliveryTarget: deliveryTarget.trim() || undefined
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        const message = data?.error ?? 'Failed to save watcher.';
        setError(message);
        toast.error(message);
        return;
      }

      const savedRule = data.rule as WatcherRuleRecord;
      setRules((prev) => [savedRule, ...prev]);
      setCompiledSpec(null);
      setPreviewEval(null);
      setPrompt('');
      setRuleName('');
      setDeliveryTarget('');
      setDeliveryChannel('none');
      toast.success(`Watcher "${savedRule.name}" activated`);
    } catch {
      setError('Network error while saving watcher.');
      toast.error('Network error while saving watcher.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: WatcherRuleRecord) {
    const nextActive = !rule.isActive;
    // Optimistic state update for zero-latency toggle feel
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, isActive: nextActive } : r)));

    try {
      const resp = await fetch(`/api/watchers/${encodeURIComponent(rule.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive })
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.rule) {
        setRules((prev) => prev.map((r) => (r.id === rule.id ? rule : r)));
        toast.error(data?.error ?? 'Failed to update watcher state.');
        return;
      }

      const updated = data.rule as WatcherRuleRecord;
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
      toast.success(updated.isActive ? `Resumed "${updated.name}"` : `Paused "${updated.name}"`);
    } catch {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? rule : r)));
      toast.error('Failed to update watcher state.');
    }
  }

  async function handleReEvaluate(rule: WatcherRuleRecord) {
    try {
      const resp = await fetch(`/api/watchers/${encodeURIComponent(rule.id)}`);
      const data = await resp.json();
      if (resp.ok && data.rule) {
        const evaluation = data.evaluation as WatcherEvaluationResult;
        setRules((prev) =>
          prev.map((r) => (r.id === rule.id ? (data.rule as WatcherRuleRecord) : r))
        );
        setPrompt(rule.naturalLanguagePrompt);
        setRuleName(rule.name);
        setCompiledSpec(rule.compiledSpec);
        setPreviewEval(evaluation);
        setCompilerMode('Live Signal Graph');
        toast.success(`Re-evaluated "${rule.name}" · ${evaluation.totalMatches} matches`);
      }
    } catch {
      toast.error('Failed to re-evaluate watcher rule.');
    }
  }

  async function handleDelete(id: string) {
    try {
      const resp = await fetch(`/api/watchers/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      if (resp.ok) {
        setRules((prev) => prev.filter((r) => r.id !== id));
        toast.success('Watcher rule deleted');
      }
    } catch {
      toast.error('Failed to delete watcher rule.');
    }
  }

  async function handleSendTestAlert(rule: WatcherRuleRecord, overrideUrl?: string) {
    const candidate = overrideUrl?.trim() || rule.deliveryTarget?.trim() || '';
    if (!candidate) {
      setInlineTestRuleId((prev) => (prev === rule.id ? null : rule.id));
      setInlineTestUrl('');
      return;
    }

    setTestingRuleId(rule.id);
    try {
      const resp = await fetch(`/api/watchers/${encodeURIComponent(rule.id)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(overrideUrl?.trim() ? { deliveryTarget: overrideUrl.trim() } : {})
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        toast.error(data?.error ?? 'Failed to send test watcher alert.');
        return;
      }
      toast.success(
        `Sent test ${data.channel === 'slack' ? 'Slack' : 'Webhook'} alert (${data.matchedCompany}, HTTP ${data.statusCode})`
      );
      setInlineTestRuleId(null);
      setInlineTestUrl('');
    } catch {
      toast.error('Network error while sending test alert.');
    } finally {
      setTestingRuleId(null);
    }
  }

  return (
    <div data-surface='editorial-light' className='min-h-screen bg-background text-foreground'>
      <WorkspaceNav
        rightSlot={
          <span className='font-mono text-[11px] text-muted-foreground'>
            {rules.filter((r) => r.isActive).length} active watcher
            {rules.filter((r) => r.isActive).length === 1 ? '' : 's'}
          </span>
        }
      />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        {/* Hero Header */}
        <div className='max-w-3xl'>
          <p className='font-mono text-[11px] uppercase tracking-wider text-muted-foreground'>
            Programmable Revenue Intelligence (BYOS)
          </p>
          <h1 className='mt-1 text-2xl font-semibold tracking-tight text-foreground'>
            Plain-English Autonomous Signal Watchers
          </h1>
          <p className='mt-2 text-sm leading-relaxed text-muted-foreground'>
            Describe any commercial buying trigger in plain English. We compile it into a strict,
            auditable Rule AST—zero SQL injection, zero black-box hallucinations—evaluate it live
            against your verified graph, and stream matches to Slack or webhooks.
          </p>
        </div>

        {/* Rule Compiler Input Card */}
        <section className='glass-panel mt-6 rounded-2xl p-5'>
          <form onSubmit={onSubmitCompile} className='space-y-3'>
            <label
              htmlFor={promptInputId}
              className='block font-mono text-[10px] uppercase tracking-wider text-muted-foreground'
            >
              Define Custom Buying-Window Trigger
            </label>
            <div className='flex flex-col gap-2.5 sm:flex-row'>
              <input
                id={promptInputId}
                type='text'
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder='e.g., Alert me when a Healthcare company clears an FDA 510(k) in CA or MA with >= 80% confidence'
                disabled={compiling}
                className='h-11 flex-1 rounded-xl border border-input bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground/75 focus:border-primary focus:bg-card focus:outline-none'
              />
              <button
                type='submit'
                disabled={compiling}
                className='inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary px-5 font-mono text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60'
              >
                {compiling ? 'Compiling AST...' : 'Compile & Test Live →'}
              </button>
            </div>
          </form>

          <div className='mt-3 flex flex-wrap items-center gap-1.5'>
            <span className='font-mono text-[10px] uppercase text-muted-foreground/75'>
              Presets:
            </span>
            {EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex}
                type='button'
                disabled={compiling}
                onClick={() => void handleCompile(ex)}
                className='cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 text-left text-[11px] text-secondary-foreground transition-colors hover:border-foreground/40 hover:text-foreground'
              >
                {ex.slice(0, 68)}...
              </button>
            ))}
          </div>

          {error && (
            <div className='mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive'>
              {error}
            </div>
          )}
        </section>

        {/* Compiled AST Inspector + Live Matches Preview */}
        {compiledSpec && previewEval && (
          <section className='mt-6 grid gap-6 lg:grid-cols-12'>
            {/* Left 5 Cols: Compiled Rule AST + Save Controls */}
            <div className='glass-card rounded-2xl border-primary/40 p-5 lg:col-span-5'>
              <div className='flex items-center justify-between'>
                <span className='font-mono text-[11px] font-semibold uppercase tracking-wider text-foreground'>
                  Compiled Signal Criteria
                </span>
                <span className='rounded bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground'>
                  {compilerMode === 'signalledger-ai' || compilerMode === 'gemini-2.5-flash'
                    ? 'SignalLedger AI'
                    : compilerMode === 'structured-rules' || compilerMode === 'deterministic-nlp'
                      ? 'Structured Rules'
                      : (compilerMode ?? 'Live Signal Graph')}{' '}
                  · {previewEval.latencyMs}ms
                </span>
              </div>

              <p className='mt-2.5 text-xs leading-relaxed text-secondary-foreground'>
                {compiledSpec.explanation}
              </p>

              <dl className='mt-4 space-y-2.5 border-t border-border/70 pt-4 font-mono text-[11px]'>
                <div className='flex justify-between gap-2'>
                  <dt className='text-muted-foreground'>Verticals</dt>
                  <dd className='text-right text-foreground'>
                    {compiledSpec.verticals.join(', ')}
                  </dd>
                </div>
                <div className='flex justify-between gap-2'>
                  <dt className='text-muted-foreground'>Signal Types</dt>
                  <dd className='text-right text-foreground'>
                    {compiledSpec.signalTypes.length > 0
                      ? compiledSpec.signalTypes.map(formatSignalLabel).join(', ')
                      : 'Any verified signal'}
                  </dd>
                </div>
                <div className='flex justify-between gap-2'>
                  <dt className='text-muted-foreground'>Min Confidence</dt>
                  <dd className='text-foreground'>
                    {Math.round(compiledSpec.minConfidence * 100)}%
                  </dd>
                </div>
                <div className='flex justify-between gap-2'>
                  <dt className='text-muted-foreground'>Recency Cap</dt>
                  <dd className='text-foreground'>
                    Last {compiledSpec.maxDaysSinceLatestSignal} days
                  </dd>
                </div>
                {compiledSpec.states.length > 0 && (
                  <div className='flex justify-between gap-2'>
                    <dt className='text-muted-foreground'>States</dt>
                    <dd className='text-foreground'>{compiledSpec.states.join(', ')}</dd>
                  </div>
                )}
                {compiledSpec.keywords.length > 0 && (
                  <div className='flex justify-between gap-2'>
                    <dt className='text-muted-foreground'>Keywords</dt>
                    <dd className='text-foreground'>{compiledSpec.keywords.join(', ')}</dd>
                  </div>
                )}
              </dl>

              {/* Save Form */}
              <div className='mt-5 space-y-3 border-t border-border pt-4'>
                <div>
                  <label
                    htmlFor={ruleNameInputId}
                    className='block font-mono text-[10px] uppercase text-muted-foreground'
                  >
                    Watcher Name
                  </label>
                  <input
                    id={ruleNameInputId}
                    type='text'
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    className='mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus:border-primary focus:bg-card focus:outline-none'
                  />
                </div>

                <div className='grid grid-cols-2 gap-2'>
                  <div>
                    <label
                      htmlFor={channelSelectId}
                      className='block font-mono text-[10px] uppercase text-muted-foreground'
                    >
                      Alert Routing
                    </label>
                    <select
                      id={channelSelectId}
                      value={deliveryChannel}
                      onChange={(e) =>
                        setDeliveryChannel(e.target.value as 'none' | 'slack' | 'webhook')
                      }
                      className='mt-1 h-9 w-full rounded-lg border border-input bg-card px-2 font-mono text-xs text-foreground'
                    >
                      <option value='none'>Dashboard Only</option>
                      <option value='slack'>Slack #signals</option>
                      <option value='webhook'>JSON Webhook</option>
                    </select>
                  </div>

                  {deliveryChannel !== 'none' && (
                    <div>
                      <label
                        htmlFor={targetUrlInputId}
                        className='block font-mono text-[10px] uppercase text-muted-foreground'
                      >
                        HTTPS Target URL
                      </label>
                      <input
                        id={targetUrlInputId}
                        type='url'
                        value={deliveryTarget}
                        onChange={(e) => setDeliveryTarget(e.target.value)}
                        placeholder='https://...'
                        className='mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 font-mono text-xs text-foreground'
                      />
                    </div>
                  )}
                </div>

                <button
                  type='button'
                  disabled={saving}
                  onClick={() => void handleSaveWatcher()}
                  className='w-full cursor-pointer rounded-xl bg-primary py-2.5 font-mono text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
                >
                  {saving
                    ? 'Activating Autonomous Watcher...'
                    : `Save Autonomous Watcher (${previewEval.totalMatches} live matches)`}
                </button>
              </div>
            </div>

            {/* Right 7 Cols: Live Evaluated Matches */}
            <div className='glass-card rounded-2xl p-5 lg:col-span-7'>
              <div className='flex items-center justify-between'>
                <h2 className='text-base font-semibold tracking-tight text-foreground'>
                  Live Graph Matches ({previewEval.totalMatches})
                </h2>
                <span className='font-mono text-[11px] text-signal-active'>
                  Showing top {previewEval.matches.length}
                </span>
              </div>

              {previewEval.matches.length > 0 ? (
                <div className='mt-4 space-y-3'>
                  {previewEval.matches.slice(0, 6).map((item) => (
                    <div
                      key={item.company.id}
                      className='rounded-xl border border-border bg-background p-3.5'
                    >
                      <div className='flex items-start justify-between gap-2'>
                        <div>
                          <Link
                            href={`/dashboard/prospects/${encodeURIComponent(item.company.id)}`}
                            className='text-sm font-semibold text-foreground hover:underline'
                          >
                            {item.company.canonicalName}
                          </Link>
                          <p className='mt-0.5 font-mono text-[11px] text-muted-foreground'>
                            {VERTICAL_LABELS[item.company.vertical]}
                            {item.company.hqState ? ` · ${item.company.hqState}` : ''}
                            {item.latestEventDate
                              ? ` · Latest ${formatShortMonospaceDate(item.latestEventDate)}`
                              : ''}
                          </p>
                        </div>
                        <Link
                          href={`/dashboard/prospects/${encodeURIComponent(item.company.id)}`}
                          className='shrink-0 font-mono text-xs font-medium text-foreground hover:underline'
                        >
                          Dossier →
                        </Link>
                      </div>

                      <p className='mt-2 line-clamp-2 text-xs text-secondary-foreground'>
                        {item.activeWindow.whyNow}
                      </p>

                      <div className='mt-2.5 flex flex-wrap gap-1.5'>
                        {item.matchReasons.map((reason) => (
                          <span
                            key={reason}
                            className='rounded border border-signal-active/30 bg-signal-active-soft px-1.5 py-0.5 font-mono text-[10px] text-signal-active'
                          >
                            ✓ {reason}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className='mt-6 rounded-xl border border-dashed border-input p-8 text-center text-xs text-muted-foreground'>
                  Zero accounts in your local graph match every constraint in this AST. Try relaxing
                  the state filter or confidence threshold.
                </div>
              )}
            </div>
          </section>
        )}

        {/* Saved Autonomous Watchers Table */}
        <section className='glass-card mt-8 rounded-2xl p-6'>
          <div className='flex items-center justify-between'>
            <div>
              <h2 className='text-base font-semibold tracking-tight text-foreground'>
                Saved Autonomous Watchers ({rules.length})
              </h2>
              <p className='mt-0.5 text-xs text-muted-foreground'>
                Evaluated automatically on every scheduled pipeline run via{' '}
                <code>pipeline/watcher_runner.py</code>.
              </p>
            </div>
          </div>

          {rules.length > 0 ? (
            <div className='mt-4 divide-y divide-border/70 rounded-xl border border-border'>
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className='flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center'
                >
                  <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                          rule.isActive
                            ? 'border-signal-active/30 bg-signal-active-soft text-signal-active'
                            : 'border-border bg-secondary text-muted-foreground'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            rule.isActive ? 'bg-signal-active' : 'bg-muted-foreground/60'
                          }`}
                        />
                        {rule.isActive ? 'Active' : 'Paused'}
                      </span>
                      <span className='font-mono text-[11px] font-semibold text-foreground'>
                        {rule.matchCount} live match{rule.matchCount === 1 ? '' : 'es'}
                      </span>
                      <span className='font-mono text-[10px] uppercase text-muted-foreground/75'>
                        route: {rule.deliveryChannel}
                      </span>
                      {rule.lastNotifiedAt && (
                        <span className='font-mono text-[10px] text-muted-foreground/75'>
                          · notified {rule.lastNotifiedAt.slice(0, 10)}
                        </span>
                      )}
                    </div>

                    <h3 className='mt-1.5 text-sm font-semibold text-foreground'>{rule.name}</h3>
                    <p className='mt-0.5 text-xs text-muted-foreground'>
                      {rule.compiledSpec.explanation}
                    </p>

                    {inlineTestRuleId === rule.id && (
                      <div className='mt-3 flex flex-col gap-2 sm:flex-row sm:items-center'>
                        <input
                          type='url'
                          value={inlineTestUrl}
                          onChange={(e) => setInlineTestUrl(e.target.value)}
                          placeholder='https://hooks.slack.com/services/... or https://...'
                          className='h-8 flex-1 rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none'
                        />
                        <button
                          type='button'
                          disabled={testingRuleId === rule.id || !inlineTestUrl.trim()}
                          onClick={() => void handleSendTestAlert(rule, inlineTestUrl)}
                          className='cursor-pointer rounded-lg bg-primary px-3 py-1.5 font-mono text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
                        >
                          {testingRuleId === rule.id ? 'Sending...' : 'Fire Test →'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className='flex shrink-0 flex-wrap items-center gap-2 font-mono text-xs'>
                    <button
                      type='button'
                      disabled={testingRuleId === rule.id}
                      onClick={() => void handleSendTestAlert(rule)}
                      className='cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1.5 text-foreground hover:border-primary disabled:opacity-50'
                    >
                      {testingRuleId === rule.id ? 'Sending...' : 'Send Test Alert'}
                    </button>
                    <button
                      type='button'
                      onClick={() => void handleReEvaluate(rule)}
                      className='cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1.5 text-foreground hover:border-primary'
                    >
                      Inspect
                    </button>
                    <button
                      type='button'
                      onClick={() => void handleToggle(rule)}
                      className='cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1.5 text-secondary-foreground hover:border-primary'
                    >
                      {rule.isActive ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type='button'
                      onClick={() => void handleDelete(rule.id)}
                      className='cursor-pointer rounded-lg border border-destructive/30 bg-card px-2.5 py-1.5 text-destructive hover:bg-destructive/10'
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className='mt-4 rounded-xl border border-dashed border-input p-8 text-center text-xs text-muted-foreground'>
              No autonomous watchers saved yet. Click one of the presets above to compile and save
              your first custom buying-signal rule.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
