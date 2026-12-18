'use client';

import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';

interface WaitlistCardProps {
  sourcePage?: string;
  compact?: boolean;
}

const ROLE_OPTIONS = [
  'VP / Head of Sales',
  'Revenue Operations',
  'Business Development / Partnerships',
  'Account Executive / SDR',
  'Founder / Commercial Lead',
  'Other'
];

export function WaitlistCard({ sourcePage = '/', compact = false }: WaitlistCardProps) {
  const [workEmail, setWorkEmail] = useState('');
  const [companyDomain, setCompanyDomain] = useState('');
  const [role, setRole] = useState('VP / Head of Sales');
  const [primaryGoal, setPrimaryGoal] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedState, setSubmittedState] = useState<'new' | 'already' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const trimmedEmail = workEmail.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your work email.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workEmail: trimmedEmail,
          companyDomain: companyDomain.trim() || undefined,
          role: role.trim() || undefined,
          primaryGoal: primaryGoal.trim() || undefined,
          sourcePage
        })
      });

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        alreadyJoined?: boolean;
        error?: string;
      } | null;

      if (!resp.ok || !data?.ok) {
        const message = data?.error ?? 'Could not complete your waitlist request.';
        setErrorMsg(message);
        toast.error(message);
        return;
      }

      if (data.alreadyJoined) {
        setSubmittedState('already');
        toast.success('You are already on the priority Design Partner list.');
      } else {
        setSubmittedState('new');
        toast.success('Design Partner spot requested. We will reach out shortly.');
      }
    } catch {
      const fallbackErr = 'Network error. Please verify your connection and try again.';
      setErrorMsg(fallbackErr);
      toast.error(fallbackErr);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      id='design-partner-waitlist'
      className={`glass-panel rounded-2xl ${compact ? 'p-5 sm:p-6' : 'p-6 sm:p-8'}`}
    >
      <div className='flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between'>
        <div className='max-w-lg'>
          <div className='flex items-center gap-2'>
            <span className='bg-signal-active inline-block h-2 w-2 rounded-full' />
            <span className='text-signal-active font-mono text-[11px] font-medium tracking-wider uppercase'>
              MedTech &amp; BioPharma Cohort
            </span>
          </div>
          <h2 className='text-foreground mt-2 text-xl font-semibold tracking-tight sm:text-2xl'>
            Request 30-Day Design Partner Pilot Access
          </h2>
          <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
            Get dedicated workspace seats, daily FDA Warning Letter &amp; ClinicalTrials.gov Slack
            watchers, and a historical CRM lift backtest run with your commercial team.
          </p>
        </div>

        <div className='w-full lg:max-w-xl'>
          {submittedState ? (
            <div className='border-signal-active/30 bg-signal-active/10 rounded-xl border p-5'>
              <p className='text-signal-active font-mono text-xs font-medium tracking-wider uppercase'>
                {submittedState === 'already' ? 'Already Registered' : 'Request Received'}
              </p>
              <p className='text-foreground mt-1.5 text-sm font-medium'>
                {submittedState === 'already'
                  ? 'Your work email is already queued on our MedTech & BioPharma cohort list.'
                  : 'Thank you — our founder team reviews every commercial pilot request within 24 hours.'}
              </p>
              <button
                type='button'
                onClick={() => {
                  setSubmittedState(null);
                  setWorkEmail('');
                  setCompanyDomain('');
                  setPrimaryGoal('');
                }}
                className='text-muted-foreground hover:text-foreground mt-3 cursor-pointer font-mono text-xs underline underline-offset-4'
              >
                Submit another teammate
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className='space-y-3'>
              <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                <label className='block'>
                  <span className='text-muted-foreground mb-1 block font-mono text-[11px] uppercase'>
                    Work Email *
                  </span>
                  <input
                    type='email'
                    required
                    value={workEmail}
                    onChange={(e) => setWorkEmail(e.target.value)}
                    placeholder='alex@medtech-corp.com'
                    className='border-input bg-card text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border px-3 text-sm transition-colors outline-none focus:ring-2'
                  />
                </label>

                <label className='block'>
                  <span className='text-muted-foreground mb-1 block font-mono text-[11px] uppercase'>
                    Company Domain
                  </span>
                  <input
                    type='text'
                    value={companyDomain}
                    onChange={(e) => setCompanyDomain(e.target.value)}
                    placeholder='medtech-corp.com'
                    className='border-input bg-card text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border px-3 text-sm transition-colors outline-none focus:ring-2'
                  />
                </label>
              </div>

              <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                <label className='block'>
                  <span className='text-muted-foreground mb-1 block font-mono text-[11px] uppercase'>
                    Role
                  </span>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className='border-input bg-card text-foreground focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border px-3 text-sm transition-colors outline-none focus:ring-2'
                  >
                    {ROLE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>

                <label className='block'>
                  <span className='text-muted-foreground mb-1 block font-mono text-[11px] uppercase'>
                    Primary Signal Goal
                  </span>
                  <input
                    type='text'
                    value={primaryGoal}
                    onChange={(e) => setPrimaryGoal(e.target.value)}
                    placeholder='e.g. Track Class II 510(k) + Phase 3 alerts'
                    className='border-input bg-card text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border px-3 text-sm transition-colors outline-none focus:ring-2'
                  />
                </label>
              </div>

              {errorMsg && (
                <p className='text-destructive text-xs font-medium' role='alert'>
                  {errorMsg}
                </p>
              )}

              <div className='flex flex-col items-start justify-between gap-3 pt-1 sm:flex-row sm:items-center'>
                <p className='text-muted-foreground font-mono text-[11px]'>
                  Strict tenant isolation · Zero shared CRM customer data
                </p>
                <button
                  type='submit'
                  disabled={submitting}
                  className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60'
                >
                  {submitting ? 'Requesting...' : 'Request Design Partner Access'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
