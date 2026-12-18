'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useThemePreferences } from '@/components/theme-preferences-provider';

const PROGRESS_STORAGE_KEY = 'sl_onboarding_steps_v1';

type StepId = 'audit' | 'watcher' | 'export';
type ProgressState = Record<StepId, boolean>;

const DEFAULT_PROGRESS: ProgressState = {
  audit: false,
  watcher: false,
  export: false
};

const stepListeners = new Set<() => void>();
let currentProgress: ProgressState = DEFAULT_PROGRESS;
let loadedProgress = false;

function subscribeProgress(listener: () => void): () => void {
  stepListeners.add(listener);
  return () => {
    stepListeners.delete(listener);
  };
}

function getProgressSnapshot(): ProgressState {
  if (!loadedProgress && typeof window !== 'undefined') {
    loadedProgress = true;
    try {
      const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ProgressState>;
        currentProgress = {
          audit: Boolean(parsed.audit),
          watcher: Boolean(parsed.watcher),
          export: Boolean(parsed.export)
        };
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return currentProgress;
}

function getServerProgressSnapshot(): ProgressState {
  return DEFAULT_PROGRESS;
}

function saveStepDone(stepId: StepId) {
  currentProgress = { ...currentProgress, [stepId]: true };
  loadedProgress = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(currentProgress));
    } catch {
      // Ignore storage quota errors
    }
  }
  for (const listener of stepListeners) {
    listener();
  }
}

interface OnboardingChecklistProps {
  onQuickExport?: () => void;
}

const STEPS: Array<{
  id: StepId;
  stepNum: string;
  title: string;
  description: string;
  href?: string;
  cta: string;
}> = [
  {
    id: 'audit',
    stepNum: '01',
    title: 'Run a 60s Live Domain Audit',
    description: 'Test ICP extraction and match accounts against open clinical & FDA windows.',
    href: '/#live-audit',
    cta: 'Open Audit →'
  },
  {
    id: 'watcher',
    stepNum: '02',
    title: 'Create a BYOS Slack Watcher',
    description:
      'Route new FDA Warning Letters or Phase 3 launches straight to your Slack channel.',
    href: '/dashboard/watchers',
    cta: 'Configure Watcher →'
  },
  {
    id: 'export',
    stepNum: '03',
    title: 'Export CSV or Send Test Alert',
    description: 'Push Clay / HubSpot enriched buying windows or validate CRM backtest lift.',
    cta: 'Run Export →'
  }
];

export function OnboardingChecklist({ onQuickExport }: OnboardingChecklistProps) {
  const { preferences, hydrated, updatePreferences } = useThemePreferences();
  const completed = useSyncExternalStore(
    subscribeProgress,
    getProgressSnapshot,
    getServerProgressSnapshot
  );
  const [dismissing, setDismissing] = useState(false);

  if (!hydrated || preferences.onboardingDismissed) {
    return null;
  }

  async function handleDismiss() {
    if (dismissing) return;
    setDismissing(true);
    const res = await updatePreferences({ onboardingDismissed: true });
    setDismissing(false);
    if (res.ok) {
      toast.success('Checklist dismissed. You can restore it anytime in Settings.');
    }
  }

  const completedCount = Object.values(completed).filter(Boolean).length;

  return (
    <section
      aria-label='Workspace Onboarding Checklist'
      className='glass-panel mb-6 rounded-2xl p-5'
    >
      <div className='flex flex-col justify-between gap-3 sm:flex-row sm:items-center'>
        <div>
          <div className='flex items-center gap-2'>
            <span className='bg-signal-active inline-block h-2 w-2 rounded-full' />
            <span className='text-signal-active font-mono text-[11px] font-medium tracking-wider uppercase'>
              Quick-Start Launchpad · {completedCount} / {STEPS.length} Completed
            </span>
          </div>
          <h2 className='text-foreground mt-1 text-base font-semibold'>
            Activate your MedTech &amp; BioPharma buying-window workflow
          </h2>
        </div>

        <button
          type='button'
          disabled={dismissing}
          onClick={handleDismiss}
          className='border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/30 inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-3 font-mono text-[11px] transition-colors disabled:opacity-50'
        >
          {dismissing ? 'Saving...' : 'Dismiss ✕'}
        </button>
      </div>

      <div className='mt-4 grid grid-cols-1 gap-3 md:grid-cols-3'>
        {STEPS.map((step) => {
          const isDone = completed[step.id];
          return (
            <div
              key={step.id}
              className={`bg-card flex flex-col justify-between rounded-xl border p-3.5 transition-colors ${
                isDone ? 'border-signal-active/50' : 'border-border'
              }`}
            >
              <div>
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-muted-foreground font-mono text-[10px] font-semibold uppercase'>
                    Step {step.stepNum}
                  </span>
                  <span
                    className={`font-mono text-[10px] uppercase ${
                      isDone ? 'text-signal-active font-semibold' : 'text-muted-foreground'
                    }`}
                  >
                    {isDone ? 'Done ✓' : 'Pending'}
                  </span>
                </div>
                <p className='text-foreground mt-1.5 text-sm font-semibold'>{step.title}</p>
                <p className='text-muted-foreground mt-1 text-xs leading-relaxed'>
                  {step.description}
                </p>
              </div>

              <div className='mt-3 flex items-center justify-between pt-1'>
                {step.href ? (
                  <Link
                    href={step.href}
                    onClick={() => saveStepDone(step.id)}
                    className='text-signal-active font-mono text-xs font-medium underline-offset-4 hover:underline'
                  >
                    {step.cta}
                  </Link>
                ) : (
                  <button
                    type='button'
                    onClick={() => {
                      saveStepDone(step.id);
                      onQuickExport?.();
                    }}
                    className='text-signal-active cursor-pointer font-mono text-xs font-medium underline-offset-4 hover:underline'
                  >
                    {step.cta}
                  </button>
                )}

                {!isDone && (
                  <button
                    type='button'
                    onClick={() => saveStepDone(step.id)}
                    className='text-muted-foreground hover:text-foreground cursor-pointer font-mono text-[10px]'
                  >
                    Mark done
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
