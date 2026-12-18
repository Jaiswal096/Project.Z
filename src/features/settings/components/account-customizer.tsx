'use client';

import Link from 'next/link';
import { toast } from 'sonner';
import { SiteFooter } from '@/components/site-footer';
import {
  useThemePreferences,
  type AccentColor,
  type SurfaceTheme,
  type UiDensity
} from '@/components/theme-preferences-provider';
import { useWorkspace } from '@/components/workspace-context';
import { WorkspaceNav } from '@/components/workspace-nav';

const SURFACE_CARDS: Array<{
  id: SurfaceTheme;
  name: string;
  description: string;
  canvasHex: string;
  cardHex: string;
  borderHex: string;
  inkHex: string;
}> = [
  {
    id: 'warm-editorial',
    name: 'Warm Editorial',
    description: 'Signature #FAF9F6 stone paper canvas with soft frosted glass cards.',
    canvasHex: '#FAF9F6',
    cardHex: '#FFFFFF',
    borderHex: '#E7E5E4',
    inkHex: '#1C1917'
  },
  {
    id: 'pure-crisp',
    name: 'Pure Crisp',
    description: 'High-contrast daylight studio white with cool architectural hairlines.',
    canvasHex: '#FCFDFF',
    cardHex: '#FFFFFF',
    borderHex: '#E2E8F0',
    inkHex: '#0F172A'
  },
  {
    id: 'slate-dark',
    name: 'Slate Dark',
    description: 'Low-glare graphite surfaces tuned for extended SDR & RevOps sessions.',
    canvasHex: '#171C26',
    cardHex: '#202634',
    borderHex: '#334155',
    inkHex: '#F1F5F9'
  },
  {
    id: 'midnight-obsidian',
    name: 'Midnight Obsidian',
    description: 'Deep #0A0C10 obsidian canvas with luminous silver acrylic glass.',
    canvasHex: '#0A0C10',
    cardHex: '#141822',
    borderHex: '#272B36',
    inkHex: '#F8FAFC'
  }
];

const ACCENT_SWATCHES: Array<{
  id: AccentColor;
  name: string;
  swatchHex: string;
  note: string;
}> = [
  { id: 'emerald', name: 'Emerald', swatchHex: '#10B981', note: 'Clinical & active status' },
  { id: 'cobalt', name: 'Cobalt', swatchHex: '#2563EB', note: 'Precision enterprise blue' },
  { id: 'amber', name: 'Amber', swatchHex: '#D97706', note: 'Warm warning & urgency' },
  { id: 'violet', name: 'Violet', swatchHex: '#7C3AED', note: 'Signal intelligence violet' },
  { id: 'rose', name: 'Rose', swatchHex: '#E11D48', note: 'High-priority escalation' }
];

export function AccountCustomizer() {
  const workspace = useWorkspace();
  const { preferences, isAuthenticated, saving, updatePreferences, resetPreferences } =
    useThemePreferences();

  async function applySurface(surfaceTheme: SurfaceTheme) {
    const res = await updatePreferences({ surfaceTheme });
    if (res.ok) {
      toast.success(
        res.synced
          ? `Saved "${surfaceTheme}" theme to your account`
          : `Previewing "${surfaceTheme}" theme locally`
      );
    } else {
      toast.error('Failed to sync surface theme preference.');
    }
  }

  async function applyAccent(accentColor: AccentColor) {
    const res = await updatePreferences({ accentColor });
    if (res.ok) {
      toast.success(
        res.synced
          ? `Saved ${accentColor} accent to your account`
          : `Previewing ${accentColor} accent locally`
      );
    } else {
      toast.error('Failed to sync accent preference.');
    }
  }

  async function applyDensity(density: UiDensity) {
    const res = await updatePreferences({ density });
    if (res.ok) {
      toast.success(
        res.synced ? `Saved ${density} layout density` : `Previewing ${density} density locally`
      );
    } else {
      toast.error('Failed to sync density preference.');
    }
  }

  async function toggleOnboarding() {
    const nextValue = !preferences.onboardingDismissed;
    const res = await updatePreferences({ onboardingDismissed: nextValue });
    if (res.ok) {
      toast.success(
        nextValue
          ? 'Quick-start checklist hidden on Prospects'
          : 'Quick-start checklist restored on Prospects'
      );
    } else {
      toast.error('Could not update checklist visibility.');
    }
  }

  async function handleReset() {
    const res = await resetPreferences();
    if (res.ok) {
      toast.success('Restored Warm Editorial + Emerald defaults.');
    } else {
      toast.error('Could not reset account preferences.');
    }
  }

  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <WorkspaceNav breadcrumb='Settings' />

      <main className='mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6'>
        <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
          <div>
            <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
              Workspace &amp; Account Preferences
            </p>
            <h1 className='text-foreground mt-1 text-2xl font-semibold tracking-tight sm:text-3xl'>
              Appearance &amp; Workspace Settings
            </h1>
            <p className='text-muted-foreground mt-1 text-sm'>
              Customize your surface theme, active signal accent, and table density. Changes preview
              live across all workspace surfaces.
            </p>
          </div>

          <button
            type='button'
            onClick={handleReset}
            disabled={saving}
            className='border-border bg-card text-foreground hover:border-foreground/40 inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border px-3.5 font-mono text-xs font-medium transition-colors disabled:opacity-50'
          >
            Reset to Default
          </button>
        </div>

        {/* Workspace Account Sync Banner */}
        <section className='glass-panel rounded-2xl p-5'>
          <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-center'>
            <div className='space-y-1'>
              <div className='flex items-center gap-2'>
                <span className='bg-signal-active inline-block h-2 w-2 rounded-full' />
                <span className='text-muted-foreground font-mono text-[11px] uppercase'>
                  {isAuthenticated ? 'Synced to Account' : 'Demo Sandbox Local Preview'}
                </span>
              </div>
              <p className='text-foreground text-sm font-medium'>
                {workspace
                  ? `${workspace.workspaceName} (${workspace.planTier.toUpperCase()})`
                  : 'SignalLedger Workspace'}
                {workspace?.email ? ` · ${workspace.email}` : ''}
              </p>
              <p className='text-muted-foreground text-xs'>
                {isAuthenticated
                  ? 'Theme, accent, density, and onboarding preferences persist to your authenticated Supabase profile.'
                  : 'You are exploring in Demo Sandbox mode. Preferences preview live and save in this browser; sign in to persist across devices.'}
              </p>
            </div>

            <div className='flex shrink-0 items-center gap-2'>
              <Link
                href='/dashboard/billing'
                className='border-border bg-card text-foreground hover:border-primary rounded-lg border px-3.5 py-2 font-mono text-xs transition-colors'
              >
                Pilot Access →
              </Link>
              {!isAuthenticated && (
                <Link
                  href='/login'
                  className='bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg px-3.5 py-2 font-mono text-xs font-medium transition-colors'
                >
                  Sign In to Sync
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Surface Themes */}
        <section className='glass-panel rounded-2xl p-6'>
          <div className='flex items-center justify-between gap-2'>
            <div>
              <h2 className='text-foreground text-base font-semibold'>Surface Theme</h2>
              <p className='text-muted-foreground mt-0.5 text-xs'>
                Choose daylight paper or low-glare dark glass across Prospects, Watchers, and CRM
                Backtest.
              </p>
            </div>
            <span className='text-muted-foreground font-mono text-[11px] uppercase'>4 themes</span>
          </div>

          <div className='mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>
            {SURFACE_CARDS.map((surface) => {
              const selected = preferences.surfaceTheme === surface.id;
              return (
                <button
                  key={surface.id}
                  type='button'
                  aria-label={`${surface.name} surface theme`}
                  aria-pressed={selected}
                  onClick={() => applySurface(surface.id)}
                  className={`bg-card flex cursor-pointer flex-col rounded-xl border p-3.5 text-left transition-all ${
                    selected
                      ? 'border-signal-active ring-signal-active/30 ring-2'
                      : 'border-border hover:border-foreground/30'
                  }`}
                >
                  {/* Visual UI Mini Swatch */}
                  <div
                    className='mb-3 h-20 w-full overflow-hidden rounded-lg border p-2'
                    style={{
                      backgroundColor: surface.canvasHex,
                      borderColor: surface.borderHex
                    }}
                  >
                    <div
                      className='flex h-full flex-col justify-between rounded-md border p-2'
                      style={{
                        backgroundColor: surface.cardHex,
                        borderColor: surface.borderHex
                      }}
                    >
                      <div className='flex items-center justify-between'>
                        <span
                          className='inline-block h-2 w-10 rounded-full opacity-80'
                          style={{ backgroundColor: surface.inkHex }}
                        />
                        <span className='bg-signal-active inline-block h-2 w-2 rounded-full' />
                      </div>
                      <div className='space-y-1'>
                        <span
                          className='block h-1.5 w-3/4 rounded-full opacity-45'
                          style={{ backgroundColor: surface.inkHex }}
                        />
                        <span
                          className='block h-1.5 w-1/2 rounded-full opacity-25'
                          style={{ backgroundColor: surface.inkHex }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className='flex items-center justify-between gap-2'>
                    <span className='text-foreground text-sm font-semibold'>{surface.name}</span>
                    {selected && (
                      <span className='text-signal-active font-mono text-[10px] font-semibold uppercase'>
                        Active
                      </span>
                    )}
                  </div>
                  <p className='text-muted-foreground mt-1 text-xs leading-relaxed'>
                    {surface.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Accent Color Swatches */}
        <section className='glass-panel rounded-2xl p-6'>
          <div className='flex items-center justify-between gap-2'>
            <div>
              <h2 className='text-foreground text-base font-semibold'>Active Signal Accent</h2>
              <p className='text-muted-foreground mt-0.5 text-xs'>
                Applies to active status dots, focus rings, confidence highlights, and quick-start
                progress.
              </p>
            </div>
            <span className='text-muted-foreground font-mono text-[11px] uppercase'>5 accents</span>
          </div>

          <div className='mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5'>
            {ACCENT_SWATCHES.map((accent) => {
              const selected = preferences.accentColor === accent.id;
              return (
                <button
                  key={accent.id}
                  type='button'
                  aria-label={`${accent.name} accent color`}
                  aria-pressed={selected}
                  onClick={() => applyAccent(accent.id)}
                  className={`bg-card flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                    selected
                      ? 'border-signal-active ring-signal-active/30 ring-2'
                      : 'border-border hover:border-foreground/30'
                  }`}
                >
                  <span
                    className='h-6 w-6 shrink-0 rounded-full border border-black/10 shadow-sm'
                    style={{ backgroundColor: accent.swatchHex }}
                  />
                  <div className='min-w-0'>
                    <div className='flex items-center gap-1.5'>
                      <span className='text-foreground text-sm font-semibold'>{accent.name}</span>
                      {selected && (
                        <span className='text-signal-active font-mono text-[10px] uppercase'>
                          ✓
                        </span>
                      )}
                    </div>
                    <p className='text-muted-foreground truncate text-[11px]'>{accent.note}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Density & Quick-Start Controls */}
        <section className='grid grid-cols-1 gap-4 md:grid-cols-2'>
          <div className='glass-panel rounded-2xl p-6'>
            <h2 className='text-foreground text-base font-semibold'>Information Density</h2>
            <p className='text-muted-foreground mt-1 text-xs'>
              Controls row padding in the Healthcare Prospects table.
            </p>
            <div className='mt-4 inline-flex rounded-xl border border-border bg-card p-1'>
              {(['comfortable', 'compact'] as UiDensity[]).map((mode) => {
                const active = preferences.density === mode;
                return (
                  <button
                    key={mode}
                    type='button'
                    aria-pressed={active}
                    onClick={() => applyDensity(mode)}
                    className={`cursor-pointer rounded-lg px-4 py-1.5 font-mono text-xs capitalize transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground font-medium'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          <div className='glass-panel rounded-2xl p-6'>
            <h2 className='text-foreground text-base font-semibold'>Quick-Start Onboarding</h2>
            <p className='text-muted-foreground mt-1 text-xs'>
              Show or dismiss the 3-step getting started checklist above the Prospects graph.
            </p>
            <div className='mt-4 flex items-center justify-between gap-3'>
              <span className='text-muted-foreground font-mono text-xs'>
                Status: {preferences.onboardingDismissed ? 'Dismissed' : 'Visible on Prospects'}
              </span>
              <button
                type='button'
                onClick={toggleOnboarding}
                className='border-border bg-card text-foreground hover:border-foreground/40 cursor-pointer rounded-lg border px-3.5 py-1.5 font-mono text-xs font-medium transition-colors'
              >
                {preferences.onboardingDismissed ? 'Restore Checklist' : 'Hide Checklist'}
              </button>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter compact />
    </div>
  );
}
